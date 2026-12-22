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
import { RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import { asOfIso, isMonth, monthKey, isPolicyChange } from '../../model/discovery-logic';
import { DiscoveryActivityService } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import { DISCOVERY_QUEUES, type DiscoveryAdmission } from '../../types/discovery.types';

/**
 * Admissions: every question the queues classified (Explore / Challenge / Revisit, with the engine's classification
 * reason), admitted or refused — a refused Revisit at framing created NO question and nothing was spent — and the
 * would-refuse records of Report mode. Filters by queue, decision, month, would-refuse and `asOf`.
 */
@Component({
  selector: 'app-discovery-admissions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Admissions</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter admissions">
      <label>
        Queue
        <select class="input" name="queue" [(ngModel)]="queue" data-testid="dq-adm-queue">
          <option value="">Any</option>
          @for (q of queues; track q) {
            <option [value]="q">{{ q }}</option>
          }
        </select>
      </label>
      <label>
        Decision
        <select class="input" name="decision" [(ngModel)]="decision" data-testid="dq-adm-decision">
          <option value="">Any</option>
          <option value="Admitted">Admitted</option>
          <option value="Refused">Refused</option>
        </select>
      </label>
      <label>
        Month (yyyy-MM)
        <input
          class="input"
          name="period"
          [(ngModel)]="period"
          placeholder="2026-12"
          data-testid="dq-adm-period"
        />
      </label>
      <label>
        <input type="checkbox" name="wr" [(ngModel)]="wouldRefuse" data-testid="dq-adm-wr" />
        would-refuse only
      </label>
      <label>
        As of (UTC)
        <input
          class="input"
          type="datetime-local"
          name="asOf"
          [(ngModel)]="asOf"
          data-testid="dq-adm-asof"
        />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state [state]="state()" (retry)="load()" emptyText="No admission matches." />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Admissions">
        <table class="tbl" data-testid="dq-adm-table">
          <caption class="sr-only">
            Admissions
          </caption>
          <thead>
            <tr>
              <th scope="col">Admission</th>
              <th scope="col">Queue</th>
              <th scope="col">Decision</th>
              <th scope="col">Why this queue</th>
              <th scope="col">Reservation</th>
              <th scope="col">Known (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (a of rows(); track a.id) {
              <tr [attr.data-testid]="'dq-adm-row-' + a.id">
                <td>
                  <a
                    [routerLink]="['/strategy-intelligence/discovery/admissions', a.id]"
                    [queryParams]="{ asOf: asOfParam() }"
                    >#{{ a.id }}</a
                  >
                  {{ a.title }}
                  <div class="small muted">
                    {{ a.source }} · {{ month(a.periodStartUtc) }} · policy v{{ a.policyVersion }}
                  </div>
                </td>
                <td>
                  {{ a.queue
                  }}{{
                    a.declaredQueue && a.declaredQueue !== a.queue
                      ? ' (declared ' + a.declaredQueue + ')'
                      : ''
                  }}
                </td>
                <td>
                  <span
                    class="pill"
                    [class]="'pill tone-' + (a.decision === 'Admitted' ? 'ok' : 'bad')"
                    >{{ a.decision }}</span
                  >
                  @if (a.wouldRefuse) {
                    <span class="pill tone-warn">would refuse (Report mode)</span>
                  }
                  @if (a.refusalReason) {
                    <div class="small">{{ a.refusalReason }}</div>
                  }
                </td>
                <td class="small">{{ a.classificationReason }}</td>
                <td class="small">{{ a.reservationState }}</td>
                <td>{{ utc(a.knownAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} · {{ total() }} admission(s)</span>
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() * size >= total()"
          (click)="go(page() + 1)"
        >
          Next
        </button>
      </div>
    }
  `,
})
export class DiscoveryAdmissionsPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly activity = inject(DiscoveryActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly queues = DISCOVERY_QUEUES;
  readonly utc = utc;
  readonly month = monthKey;
  readonly size = 50;
  queue = '';
  decision = '';
  period = '';
  wouldRefuse = false;
  asOf = '';
  readonly page = signal(1);
  readonly asOfParam = () => asOfIso(this.asOf);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<DiscoveryAdmission>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe((t) => {
        // A policy change moves budgets only (the status view): this queue did not change.
        if (!isPolicyChange(t.kind)) this.load(true);
      });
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
    const p = this.period.trim();
    if (p && !isMonth(p)) {
      this.problem.set('The month is yyyy-MM.');
      return;
    }
    this.problem.set(null);
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .admissions({
        queue: this.queue || null,
        decision: this.decision || null,
        period: p || null,
        wouldRefuse: this.wouldRefuse ? true : null,
        asOf: asOfIso(this.asOf),
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the admissions.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the admissions.'));
        },
      });
  }
}
