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
import { utc } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { DOSSIER_AREA, stringsOf, words } from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import {
  ADMISSION_SOURCES,
  ADMISSION_STAGES,
  type StrategyAdmission,
} from '../../types/dossier.types';

/** Admission records (`GET strategy-admissions/list`, smx.read): every version, filterable by strategy, source, stage, backfilled and as-of. */
@Component({
  selector: 'app-sd-admissions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Admission records</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="load()" aria-label="Filter admission records">
      <label>
        Strategy id
        <input
          class="input"
          name="sid"
          inputmode="numeric"
          [(ngModel)]="strategy"
          data-testid="sd-a-strategy"
        />
      </label>
      <label>
        Source
        <select class="input" name="src" [(ngModel)]="source" data-testid="sd-a-source">
          <option value="">Any</option>
          @for (s of sources; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <label>
        Stage
        <select class="input" name="stage" [(ngModel)]="stage">
          <option value="">Any</option>
          @for (s of stages; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <label>
        Backfilled
        <select class="input" name="bf" [(ngModel)]="backfilled" data-testid="sd-a-backfilled">
          <option value="">Either</option>
          <option value="true">Backfilled only</option>
          <option value="false">Recorded at the time</option>
        </select>
      </label>
      <label>
        As of (UTC)
        <input class="input" type="datetime-local" name="asof" [(ngModel)]="asOf" />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No admission record matches."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Admission records">
        <table class="tbl" data-testid="sd-a-table">
          <caption class="sr-only">
            Admission records, newest first · times in UTC
          </caption>
          <thead>
            <tr>
              <th scope="col">Record</th>
              <th scope="col">Strategy</th>
              <th scope="col">Source · stage</th>
              <th scope="col">Hypothesis</th>
              <th scope="col">Envelope</th>
              <th scope="col">Gaps</th>
              <th scope="col">Known</th>
            </tr>
          </thead>
          <tbody>
            @for (a of rows(); track a.id) {
              <tr [attr.data-testid]="'sd-a-row-' + a.id">
                <td>
                  <a [routerLink]="[area, 'admissions', a.id]">#{{ a.id }} v{{ a.version }}</a
                  >{{ a.backfilled ? ' · backfilled' : '' }}
                </td>
                <td>
                  <a [routerLink]="[area, 'strategies', a.strategyId]">#{{ a.strategyId }}</a>
                </td>
                <td>{{ a.source }} · {{ a.stage }}</td>
                <td class="small">{{ a.hypothesis ?? 'not stated' }}</td>
                <td>{{ words(a.envelopeBasis) }}</td>
                <td>{{ gaps(a) }}</td>
                <td class="small">{{ utc(a.knownAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="small muted">{{ total() }} record(s).</p>
    }
  `,
})
export class SdAdmissionsPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = DOSSIER_AREA;
  readonly utc = utc;
  readonly words = words;
  readonly sources = ADMISSION_SOURCES;
  readonly stages = ADMISSION_STAGES;
  strategy = '';
  source = '';
  stage = '';
  backfilled = '';
  asOf = '';
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<StrategyAdmission>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnInit(): void {
    this.strategy = this.route?.snapshot.queryParamMap.get('strategyId') ?? '';
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('admissions')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  gaps(a: StrategyAdmission): string {
    const n = stringsOf(a.evidenceGaps).length;
    return n ? `${n} gap(s)` : 'none';
  }

  load(quiet = false): void {
    const s = this.strategy.trim();
    if (s && !/^[1-9]\d*$/.test(s)) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    this.loading.set(true);
    if (!quiet) this.state.set(LOADING);
    this.api
      .admissions({
        strategyId: s ? Number(s) : null,
        source: this.source || null,
        stage: this.stage || null,
        backfilled: this.backfilled === '' ? null : this.backfilled === 'true',
        asOf: asOfIso(this.asOf),
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the admission records.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the admission records.'));
        },
      });
  }
}
