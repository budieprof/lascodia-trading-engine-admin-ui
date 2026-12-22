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
import { positiveId, utc } from '@features/portfolio-intelligence/model/pi-logic';

import { asOfIso, isMonth, resourceText, isPolicyChange } from '../../model/discovery-logic';
import { DiscoveryActivityService } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import { DISCOVERY_QUEUES, type DiscoveryCharge } from '../../types/discovery.types';

/**
 * Charges: attributions of RI ledger rows to a queue — trials and history buckets from the exposure ledger, compute and
 * tokens from settled mandate reservations, refused search attempts at zero cost — each with its ledger source key
 * (unique: never charged twice), attribution and report-only flags.
 */
@Component({
  selector: 'app-discovery-charges',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Charges</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter charges">
      <label>
        Queue
        <select class="input" name="queue" [(ngModel)]="queue" data-testid="dq-ch-queue">
          <option value="">Any</option>
          @for (q of queues; track q) {
            <option [value]="q">{{ q }}</option>
          }
        </select>
      </label>
      <label>
        Source
        <select class="input" name="src" [(ngModel)]="sourceKind" data-testid="dq-ch-source">
          <option value="">Any</option>
          <option value="Exposure">Exposure ledger</option>
          <option value="Budget">Mandate budget</option>
          <option value="RefusedAttempt">Refused attempt</option>
        </select>
      </label>
      <label>
        Month (yyyy-MM)
        <input class="input" name="period" [(ngModel)]="period" placeholder="2026-12" />
      </label>
      <label>
        Investigation id
        <input class="input" name="inv" inputmode="numeric" [(ngModel)]="investigation" />
      </label>
      <label>
        As of (UTC)
        <input
          class="input"
          type="datetime-local"
          name="asOf"
          [(ngModel)]="asOf"
          data-testid="dq-ch-asof"
        />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state [state]="state()" (retry)="load()" emptyText="No charge matches." />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Charges">
        <table class="tbl" data-testid="dq-ch-table">
          <caption class="sr-only">
            Charges with their ledger source
          </caption>
          <thead>
            <tr>
              <th scope="col">Charge</th>
              <th scope="col">Queue</th>
              <th scope="col">Ledger source</th>
              <th scope="col">Amount</th>
              <th scope="col">Attribution</th>
              <th scope="col">Occurred (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (c of rows(); track c.id) {
              <tr [attr.data-testid]="'dq-ch-row-' + c.id">
                <td>
                  <a
                    [routerLink]="['/strategy-intelligence/discovery/charges', c.id]"
                    [queryParams]="{ asOf: asOfParam() }"
                    >#{{ c.id }}</a
                  >
                </td>
                <td>{{ c.queue }}</td>
                <td class="small">
                  {{ c.sourceKind }} <code>{{ c.sourceKey }}</code>
                  @if (c.symbol) {
                    <div>{{ c.symbol }} {{ c.timeframe }} · {{ c.outcomeFamily }}</div>
                  }
                  @if (c.freshnessReportOnly) {
                    <span class="pill tone-warn">freshness report-only</span>
                  }
                  @if (c.queueReportOnly) {
                    <span class="pill tone-warn">queue report mode</span>
                  }
                </td>
                <td class="small">{{ res(c.amount) }}</td>
                <td class="small">
                  {{ c.attribution }}
                  @if (c.investigationId) {
                    ·
                    <a
                      [routerLink]="[
                        '/research-studio/intelligence/investigations',
                        c.investigationId,
                      ]"
                      >investigation #{{ c.investigationId }}</a
                    >
                  }
                  @if (c.note) {
                    <div class="muted">{{ c.note }}</div>
                  }
                </td>
                <td>{{ utc(c.occurredAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} · {{ total() }} charge(s)</span>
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
export class DiscoveryChargesPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly activity = inject(DiscoveryActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly queues = DISCOVERY_QUEUES;
  readonly utc = utc;
  readonly res = resourceText;
  readonly size = 50;
  queue = '';
  sourceKind = '';
  period = '';
  investigation = '';
  asOf = '';
  readonly page = signal(1);
  readonly asOfParam = () => asOfIso(this.asOf);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<DiscoveryCharge>>>(LOADING);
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
      .charges({
        queue: this.queue || null,
        sourceKind: this.sourceKind || null,
        period: p || null,
        investigationId: positiveId(this.investigation.trim()),
        asOf: asOfIso(this.asOf),
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the charges.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the charges.'));
        },
      });
  }
}
