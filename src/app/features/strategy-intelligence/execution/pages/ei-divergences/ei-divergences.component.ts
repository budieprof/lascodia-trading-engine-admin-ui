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
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc, utcDate } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import {
  CLASS_LABEL,
  CLASS_TONE,
  EXECUTION_AREA,
  pctText,
  routeAbsence,
} from '../../model/execution-logic';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import { DIVERGENCE_CLASSES, type ExecutionDivergence } from '../../types/execution.types';

/**
 * Divergence analyses (`GET divergences/list`, smx.read): per strategy, symbol and account mode, realised against assumed
 * cost per fill over the window, the class (within the assumption, insufficient evidence, economic change, feed defect,
 * execution defect), material / persistent and the evidence counts. `latestOnly` keeps the newest per strategy / symbol /
 * mode. A stored analysis is append-only: a new row only when the result changed.
 */
@Component({
  selector: 'app-ei-divergences',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Divergences</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter divergences">
      <label>
        Strategy id
        <input
          class="input"
          name="strategy"
          inputmode="numeric"
          [(ngModel)]="strategy"
          data-testid="ei-dv-strategy"
        />
      </label>
      <label>
        Symbol
        <input class="input" name="symbol" maxlength="20" [(ngModel)]="symbol" />
      </label>
      <label>
        Class
        <select class="input" name="cls" [(ngModel)]="classification" data-testid="ei-dv-class">
          <option value="">Any</option>
          @for (c of classes; track c) {
            <option [value]="c">{{ label[c] }}</option>
          }
        </select>
      </label>
      <label class="check">
        <input type="checkbox" name="latest" [(ngModel)]="latestOnly" data-testid="ei-dv-latest" />
        Newest per strategy / symbol / mode only
      </label>
      <label>
        As of (UTC)
        <input class="input" type="datetime-local" name="asOf" [(ngModel)]="asOf" />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No divergence analysis matches."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Divergences">
        <table class="tbl" data-testid="ei-dv-table">
          <caption class="sr-only">
            Divergence analyses, newest first
          </caption>
          <thead>
            <tr>
              <th scope="col">Analysis</th>
              <th scope="col">Strategy · symbol</th>
              <th scope="col">Class</th>
              <th scope="col">Excess</th>
              <th scope="col">Comparable fills · sessions</th>
              <th scope="col">Window (UTC)</th>
              <th scope="col">Route</th>
            </tr>
          </thead>
          <tbody>
            @for (d of rows(); track d.id) {
              <tr [attr.data-testid]="'ei-dv-row-' + d.id">
                <td>
                  <a [routerLink]="[area, 'divergences', d.id]">#{{ d.id }}</a>
                </td>
                <td>
                  #{{ d.strategyId }} · {{ d.symbol }}
                  <span class="small muted">{{ d.isPaperAccount ? 'paper' : 'live' }}</span>
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (tone[d.classification] ?? 'muted')">{{
                    label[d.classification] ?? d.classification
                  }}</span>
                  @if (d.material) {
                    <span class="pill tone-warn">material</span>
                  }
                  @if (d.persistent) {
                    <span class="pill tone-info">persistent</span>
                  }
                </td>
                <td>
                  {{ pct(d.excessRatio)
                  }}{{ d.dominantComponent ? ' · ' + d.dominantComponent : '' }}
                </td>
                <td>{{ d.fills }} · {{ d.sessions }}</td>
                <td class="small">{{ date(d.windowFromUtc) }} – {{ date(d.windowToUtc) }}</td>
                <td [attr.data-testid]="'ei-dv-route-' + d.id">
                  @if (d.routeId) {
                    route #{{ d.routeId }}
                  } @else if (absent(d)?.kind === 'hidden') {
                    <span class="small warn">hidden from you or does not exist</span>
                  } @else {
                    not routed
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} · {{ total() }} analysis(es)</span>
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
export class EiDivergencesPageComponent implements OnInit {
  readonly absent = (d: {
    classification: string;
    routeId: number | null;
    routeState?: string | null;
  }) => routeAbsence(d);
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = EXECUTION_AREA;
  readonly classes = DIVERGENCE_CLASSES;
  readonly tone = CLASS_TONE;
  readonly label = CLASS_LABEL;
  readonly pct = pctText;
  readonly utc = utc;
  readonly date = utcDate;
  readonly size = 50;
  strategy = '';
  symbol = '';
  classification = '';
  latestOnly = true;
  asOf = '';
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<ExecutionDivergence>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('strategyId') ?? '';
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('divergences')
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
      .divergences({
        strategyId,
        symbol: this.symbol.trim() || null,
        classification: this.classification || null,
        latestOnly: this.latestOnly ? true : null,
        asOf: asOfIso(this.asOf),
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the divergences.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the divergences.'));
        },
      });
  }
}
