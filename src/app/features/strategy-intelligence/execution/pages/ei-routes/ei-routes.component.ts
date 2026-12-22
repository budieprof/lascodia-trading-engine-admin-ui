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

import {
  CLASS_LABEL,
  EXECUTION_AREA,
  RI_INVESTIGATION,
  RI_QUESTION,
  ROUTE_STATE_TONE,
} from '../../model/execution-logic';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import { ROUTE_STATES, type ExecutionRoute } from '../../types/execution.types';

/**
 * Routes to research (`GET routes/list`, smx.read; FR-X20): each routable divergence became ONE RI question and ONE Queued
 * investigation on the `execution` track (one per strategy | symbol | mode | class, ever), open first. The question link
 * opens it in Research Intelligence (intel.read there).
 */
@Component({
  selector: 'app-ei-routes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Routes to research</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      SMX proposes and never applies: a route asks research a question; the discovery queues admit
      it like any other.
    </p>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter routes">
      <label>
        Strategy id
        <input class="input" name="strategy" inputmode="numeric" [(ngModel)]="strategy" />
      </label>
      <label>
        State
        <select class="input" name="state" [(ngModel)]="routeState" data-testid="ei-rt-state">
          <option value="">Any</option>
          @for (s of states; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No divergence has been routed to research."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Routes">
        <table class="tbl" data-testid="ei-rt-table">
          <caption class="sr-only">
            Divergences routed to research, open first
          </caption>
          <thead>
            <tr>
              <th scope="col">Route</th>
              <th scope="col">Strategy · symbol</th>
              <th scope="col">Class</th>
              <th scope="col">State</th>
              <th scope="col">Research</th>
              <th scope="col">Reopened</th>
              <th scope="col">Updated (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.id) {
              <tr [attr.data-testid]="'ei-rt-row-' + r.id">
                <td>
                  #{{ r.id }}
                  <div class="small">
                    <a [routerLink]="[area, 'divergences', r.lastDivergenceId]"
                      >latest divergence #{{ r.lastDivergenceId }}</a
                    >
                  </div>
                </td>
                <td>
                  #{{ r.strategyId }} · {{ r.symbol }}
                  <span class="small muted">{{ r.isPaperAccount ? 'paper' : 'live' }}</span>
                </td>
                <td>{{ classLabel[r.classification] ?? r.classification }}</td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (tone[r.state] ?? 'muted')">{{
                    r.state
                  }}</span>
                </td>
                <td>
                  @if (r.researchQuestionId) {
                    <a [routerLink]="[question, r.researchQuestionId]"
                      >Question #{{ r.researchQuestionId }}</a
                    >
                  } @else {
                    pending
                  }
                  @if (r.investigationId) {
                    ·
                    <a [routerLink]="[investigation, r.investigationId]"
                      >investigation #{{ r.investigationId }}</a
                    >
                  }
                </td>
                <td>{{ r.reopenCount }}</td>
                <td>{{ utc(r.updatedAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} · {{ total() }} route(s)</span>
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
export class EiRoutesPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = EXECUTION_AREA;
  readonly question = RI_QUESTION;
  readonly investigation = RI_INVESTIGATION;
  readonly states = ROUTE_STATES;
  readonly tone = ROUTE_STATE_TONE;
  readonly classLabel = CLASS_LABEL;
  readonly utc = utc;
  readonly size = 50;
  strategy = '';
  routeState = '';
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<ExecutionRoute>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('routes')
        .subscribe(() => !this.loading() && this.load(true));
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
    const strategyId = positiveId(this.strategy.trim());
    if (this.strategy.trim() && strategyId === null) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .routes({
        strategyId,
        state: this.routeState || null,
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the routes.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the routes.'));
        },
      });
  }
}
