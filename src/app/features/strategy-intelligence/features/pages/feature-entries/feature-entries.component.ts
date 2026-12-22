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

import {
  FC_AREA,
  PARITY_TEXT,
  PARITY_TONE,
  PREDICTOR_STATUS_TEXT,
  TIMING_TONE,
  equivalentsCountText,
  isoOf,
  trialsText,
} from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import { FEATURE_KINDS, type FeatureCatalogEntrySummary } from '../../types/feature.types';

const PAGE = 50;

/**
 * The catalogue (`entries/list`): every visible feature, filtered by kind, timing, symbol, timeframe and text; current
 * versions by default, every version on request, or the version current AS OF an instant (NFR-X02). The engine filters and
 * counts; the console never derives a total from the rows it was sent.
 */
@Component({
  selector: 'app-feature-entries',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Catalogue</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter the catalogue">
      <label>
        Kind
        <select class="input" name="kind" [(ngModel)]="kind" data-testid="fc-ent-kind">
          <option value="">Any</option>
          @for (k of kinds; track k) {
            <option [value]="k">{{ k }}</option>
          }
        </select>
      </label>
      <label>
        Timing
        <select class="input" name="timing" [(ngModel)]="timing" data-testid="fc-ent-timing">
          <option value="">Any</option>
          <option value="Predictor">Predictor</option>
          <option value="Diagnostic">Diagnostic</option>
        </select>
      </label>
      <label>
        Symbol
        <input
          class="input"
          name="symbol"
          [(ngModel)]="symbol"
          maxlength="20"
          data-testid="fc-ent-symbol"
        />
      </label>
      <label>
        Timeframe
        <input
          class="input"
          name="tf"
          [(ngModel)]="timeframe"
          maxlength="10"
          data-testid="fc-ent-tf"
        />
      </label>
      <label>
        Name or key contains
        <input
          class="input"
          name="search"
          [(ngModel)]="search"
          maxlength="200"
          data-testid="fc-ent-search"
        />
      </label>
      <label>
        As of (UTC)
        <input
          class="input"
          type="datetime-local"
          name="asOf"
          [(ngModel)]="asOf"
          data-testid="fc-ent-asof"
        />
      </label>
      <label>
        <input type="checkbox" name="all" [(ngModel)]="allVersions" data-testid="fc-ent-all" />
        every version
      </label>
      <button type="submit" class="btn btn-sm" data-testid="fc-ent-apply">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No feature matches this filter."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Catalogue entries">
        <table class="tbl" data-testid="fc-ent-table">
          <caption class="sr-only">
            Catalogue entries by kind and key
          </caption>
          <thead>
            <tr>
              <th scope="col">Feature</th>
              <th scope="col">Kind · version</th>
              <th scope="col">Timing</th>
              <th scope="col">Predictor status</th>
              <th scope="col">Serving</th>
              <th scope="col">Equivalents</th>
              <th scope="col">Search trials</th>
              <th scope="col">Known (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (e of rows(); track e.id) {
              <tr [attr.data-testid]="'fc-ent-row-' + e.id">
                <td>
                  <a [routerLink]="[area, 'entries', e.id]">{{ e.displayName }}</a>
                  <div class="small muted">
                    <code>{{ e.featureKey }}</code>{{
                      e.symbol ? ' · ' + e.symbol + ' ' + (e.timeframe ?? '') : ''
                    }}
                  </div>
                </td>
                <td>{{ e.kind }} · v{{ e.version }}{{ e.isCurrent ? '' : ' (superseded)' }}</td>
                <td>
                  <span
                    class="pill"
                    [class]="'pill tone-' + (timingTone[e.timingClass] ?? 'muted')"
                    >{{ e.timingClass }}</span
                  >
                </td>
                <td class="small">{{ predictorText[e.predictorStatus] ?? e.predictorStatus }}</td>
                <td>
                  <span
                    class="pill"
                    [class]="'pill tone-' + (parityTone[e.servingParity] ?? 'muted')"
                    >{{ parityText[e.servingParity] ?? e.servingParity }}</span
                  >
                </td>
                <td
                  [class.small]="!e.equivalents"
                  [attr.data-testid]="'fc-ent-eq-' + e.id"
                  [attr.title]="
                    e.equivalents
                      ? null
                      : 'The engine sends 0 for a feature never scanned too: open the entry to see whether a scan ran.'
                  "
                >
                  {{ eqText(e.equivalents) }}
                </td>
                <td class="small">
                  {{ trials(e.searchTrials) }}{{ e.trialFamily ? ' · ' + e.trialFamily : '' }}
                </td>
                <td class="small">{{ utc(e.knownAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small" data-testid="fc-ent-total"
          >Page {{ page() }} · {{ total() }} feature version(s) visible to you</span
        >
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
export class FeatureEntriesPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = FC_AREA;
  readonly kinds = FEATURE_KINDS;
  readonly utc = utc;
  readonly timingTone = TIMING_TONE;
  readonly parityTone = PARITY_TONE;
  readonly parityText = PARITY_TEXT;
  readonly predictorText = PREDICTOR_STATUS_TEXT;
  readonly size = PAGE;
  kind = '';
  timing = '';
  symbol = '';
  timeframe = '';
  search = '';
  asOf = '';
  allVersions = false;
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<FeatureCatalogEntrySummary>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    const k = q?.get('kind');
    if (k && (FEATURE_KINDS as readonly string[]).includes(k)) this.kind = k;
    const t = q?.get('timing');
    if (t === 'Predictor' || t === 'Diagnostic') this.timing = t;
    const text = q?.get('search');
    if (text) this.search = text.slice(0, 200);
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  trials(n: number | null): string {
    return trialsText(n);
  }

  eqText(n: number | null): string {
    return equivalentsCountText(n);
  }

  apply(): void {
    if (this.asOf.trim() && !isoOf(this.asOf)) {
      this.problem.set('As of is a date and time (UTC).');
      return;
    }
    this.problem.set(null);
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
      .entries({
        kind: this.kind || null,
        timing: this.timing || null,
        symbol: this.symbol.trim().toUpperCase() || null,
        timeframe: this.timeframe.trim() || null,
        search: this.search.trim() || null,
        currentOnly: !this.allVersions,
        asOf: isoOf(this.asOf),
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the catalogue filter.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the catalogue.'));
        },
      });
  }
}
