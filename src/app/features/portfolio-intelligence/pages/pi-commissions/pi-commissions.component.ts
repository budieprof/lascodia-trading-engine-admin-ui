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
import {
  OUTCOME_LABEL,
  outcomeOfCommission,
  preRegistrationView,
  statusTone,
} from '../../model/pi-investigate';
import { positiveId, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import { COMMISSION_STATUSES, type PortfolioCommissionDto } from '../../types/pi-investigate.types';

const KINDS = [
  '',
  'ContributionFell',
  'DrawdownImprovedAfterAdmission',
  'DeteriorateTogether',
  'LittleCapital',
  'AllocationKeepsChanging',
  'SharedExposureConcentration',
  'InsufficientEvidence',
];
const PAGE = 20;

/** PI-4 commissions (FR-P17): every bounded question the portfolio sent to research, with its outcome kind and status. */
@Component({
  selector: 'app-pi-commissions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Commissions</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      Each commission is an RI question with a queued investigation the Research Director ranks and
      funds with everything else. Nothing is run by Portfolio Intelligence itself and nothing is
      applied to an account.
    </p>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter commissions">
      <label>
        Account id
        <input
          class="input"
          name="acct"
          inputmode="numeric"
          [(ngModel)]="accountText"
          data-testid="pi-cms-account"
        />
      </label>
      <label>
        Status
        <select class="input" name="status" [(ngModel)]="status" data-testid="pi-cms-status">
          <option value="">Any</option>
          @for (s of statuses; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <label>
        Observation
        <select class="input" name="kind" [(ngModel)]="kind" data-testid="pi-cms-kind">
          @for (k of kinds; track k) {
            <option [value]="k">{{ k || 'Any' }}</option>
          }
        </select>
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
    </form>
    @if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-cms-unavailable">
        <strong>Not available yet.</strong> This engine does not serve Portfolio Intelligence
        investigations (PI-4) yet.
      </p>
    } @else {
      <app-rs-panel-state [state]="panel()" (retry)="load()" emptyText="No commission yet." />
    }
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Commissions">
        <table class="tbl" data-testid="pi-cms-table">
          <caption class="sr-only">
            Commissions, newest first
          </caption>
          <thead>
            <tr>
              <th scope="col">Commission</th>
              <th scope="col">Outcome</th>
              <th scope="col">Status</th>
              <th scope="col">Observation</th>
              <th scope="col">Research</th>
              <th scope="col">Decision fixed in advance</th>
              <th scope="col">Created (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (c of rows(); track c.id) {
              <tr [attr.data-testid]="'pi-cms-row-' + c.id">
                <td>
                  <a [routerLink]="['/portfolio-intelligence/commissions', c.id]">#{{ c.id }}</a>
                  <div class="small">{{ c.question }}</div>
                </td>
                <td class="small">
                  {{ outcome(c) }}
                  @if (c.replayCount > 0) {
                    <div class="muted">replayed {{ c.replayCount }}×</div>
                  }
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + tone(c.status)">{{ c.status }}</span>
                </td>
                <td class="small">{{ c.observationKind }} · evidence {{ c.evidenceVolume }}</td>
                <td class="small">
                  @if (c.investigationId) {
                    <a
                      [routerLink]="[
                        '/research-studio/intelligence/investigations',
                        c.investigationId,
                      ]"
                      >investigation #{{ c.investigationId }}</a
                    >
                  }
                  @if (c.returnComparisonId) {
                    ·
                    <a [routerLink]="['/portfolio-intelligence/comparisons', c.returnComparisonId]"
                      >comparison #{{ c.returnComparisonId }}</a
                    >
                  }
                </td>
                <td class="small" [attr.data-testid]="'pi-cms-prereg-' + c.id">
                  @let pr = preReg(c);
                  <span
                    class="pill"
                    [class]="
                      'pill tone-' +
                      (pr.state === 'available' ? 'ok' : pr.state === 'none' ? 'muted' : 'warn')
                    "
                    >{{ pr.state }}</span
                  >
                  {{ pr.state === 'available' ? pr.decision : pr.text }}
                </td>
                <td>{{ utc(c.createdAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} of {{ pages() }} · {{ total() }} commission(s)</span>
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
export class PiCommissionsPageComponent implements OnInit {
  private readonly api = inject(PiInvestigateApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = COMMISSION_STATUSES;
  readonly kinds = KINDS;
  readonly utc = utc;
  readonly tone = statusTone;
  accountText = '';
  status = '';
  kind = '';
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly state = signal<PiState<PagedData<PortfolioCommissionDto>>>(LOADING);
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
      const sub = this.activity.changes('commissions').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  readonly preReg = preRegistrationView;

  outcome(c: PortfolioCommissionDto): string {
    return OUTCOME_LABEL[outcomeOfCommission(c)];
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
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .commissions({
        accountId: positiveId(this.accountText.trim()),
        status: this.status || null,
        kind: this.kind || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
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
