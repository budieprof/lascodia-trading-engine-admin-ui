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

import {
  OUTCOME_TONE,
  asOfIso,
  isMonth,
  resourceText,
  isPolicyChange,
} from '../../model/discovery-logic';
import { DiscoveryActivityService } from '../../services/discovery-activity.service';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import {
  DISCOVERY_OUTCOME_KINDS,
  DISCOVERY_QUEUES,
  type DiscoveryOutcome,
} from '../../types/discovery.types';

/**
 * Outcomes: one append-only row per ended investigation — negative and inconclusive results PRESERVED (a ruled-out idea
 * is information, not a failure) — with the finding statement and reopen condition as they stood, variants run, the
 * handoff when it became a strategy, and what it cost.
 */
@Component({
  selector: 'app-discovery-outcomes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Outcomes</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter outcomes">
      <label>
        Queue
        <select class="input" name="queue" [(ngModel)]="queue" data-testid="dq-out-queue">
          <option value="">Any</option>
          @for (q of queues; track q) {
            <option [value]="q">{{ q }}</option>
          }
        </select>
      </label>
      <label>
        Kind
        <select class="input" name="kind" [(ngModel)]="kind" data-testid="dq-out-kind">
          <option value="">Any</option>
          @for (k of kinds; track k) {
            <option [value]="k">{{ k }}</option>
          }
        </select>
      </label>
      <label>
        Month (yyyy-MM)
        <input class="input" name="period" [(ngModel)]="period" placeholder="2026-12" />
      </label>
      <label>
        As of (UTC)
        <input
          class="input"
          type="datetime-local"
          name="asOf"
          [(ngModel)]="asOf"
          data-testid="dq-out-asof"
        />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No investigation ended in this filter."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Outcomes">
        <table class="tbl" data-testid="dq-out-table">
          <caption class="sr-only">
            Outcomes, negative results included
          </caption>
          <thead>
            <tr>
              <th scope="col">Investigation</th>
              <th scope="col">Queue</th>
              <th scope="col">Outcome</th>
              <th scope="col">Finding</th>
              <th scope="col">Spent</th>
              <th scope="col">Ended (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (o of rows(); track o.id) {
              <tr [attr.data-testid]="'dq-out-row-' + o.id">
                <td>
                  <a
                    [routerLink]="[
                      '/research-studio/intelligence/investigations',
                      o.investigationId,
                    ]"
                    >#{{ o.investigationId }}</a
                  >
                  {{ o.title }}
                </td>
                <td>{{ o.queue }}</td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (tone[o.kind] ?? 'muted')">{{
                    o.kind
                  }}</span>
                  <div class="small muted">
                    {{ o.investigationOutcome }}{{ o.reason ? ' — ' + o.reason : '' }}
                  </div>
                </td>
                <td class="small">
                  @if (o.findingId) {
                    <a [routerLink]="['/research-studio/intelligence/findings', o.findingId]"
                      >finding #{{ o.findingId }}</a
                    >
                    ({{ o.evidenceState }})
                  }
                  @if (o.statement) {
                    <div>{{ o.statement }}</div>
                  }
                  @if (o.reopenCondition) {
                    <div class="muted">Reopen if: {{ o.reopenCondition }}</div>
                  }
                  @if (o.strategyId) {
                    <div>
                      →
                      <a [routerLink]="['/strategies', o.strategyId]"
                        >strategy #{{ o.strategyId }}</a
                      >
                      (handoff #{{ o.handoffId }})
                    </div>
                  }
                  <div class="muted">
                    {{ o.variantsRun }} variant(s) · {{ o.attempts }} attempt(s)
                  </div>
                </td>
                <td class="small">{{ res(o.spent) }}</td>
                <td>{{ utc(o.endedAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} · {{ total() }} outcome(s)</span>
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
export class DiscoveryOutcomesPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly activity = inject(DiscoveryActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly queues = DISCOVERY_QUEUES;
  readonly kinds = DISCOVERY_OUTCOME_KINDS;
  readonly tone = OUTCOME_TONE;
  readonly utc = utc;
  readonly res = resourceText;
  readonly size = 50;
  queue = '';
  kind = '';
  period = '';
  asOf = '';
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<DiscoveryOutcome>>>(LOADING);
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
      .outcomes({
        queue: this.queue || null,
        kind: this.kind || null,
        period: p || null,
        asOf: asOfIso(this.asOf),
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the outcomes.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the outcomes.'));
        },
      });
  }
}
