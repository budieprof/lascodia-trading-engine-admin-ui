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

import { FC_AREA, equivalenceText, isoOf } from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import type { FeatureEquivalence } from '../../types/feature.types';

const PAGE = 50;

/**
 * Equivalences (`equivalences/list`): pairs found identical by definition (name-free canonical form) or by rank correlation
 * (|ρ| ≥ 0.95 on ≥ 250 common rows; a mirror is `inverse`), with the population each was found on. REPORTED, never merged:
 * both features keep their own entries and history. Append-only; `asOf` shows what was known then.
 */
@Component({
  selector: 'app-feature-equivalences',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Equivalences</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      Equivalence is evidence that two features carry the same information. It is reported, never
      merged.
    </p>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter equivalences">
      <label>
        Feature key
        <input
          class="input"
          name="key"
          maxlength="300"
          [(ngModel)]="featureKey"
          data-testid="fc-eq-key"
        />
      </label>
      <label>
        Method
        <select class="input" name="method" [(ngModel)]="method" data-testid="fc-eq-method">
          <option value="">Any</option>
          <option value="Definition">Definition</option>
          <option value="RankCorrelation">Rank correlation</option>
        </select>
      </label>
      <label>
        As of (UTC)
        <input class="input" type="datetime-local" name="asOf" [(ngModel)]="asOf" />
      </label>
      <label>
        <input
          type="checkbox"
          name="renamed"
          [(ngModel)]="renamedOnly"
          data-testid="fc-eq-renamed"
        />
        renamed copies only
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state [state]="state()" (retry)="load()" [emptyText]="emptyText()" />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Equivalences">
        <table class="tbl" data-testid="fc-eq-table">
          <caption class="sr-only">
            Equivalent feature pairs, newest first
          </caption>
          <thead>
            <tr>
              <th scope="col">Feature A</th>
              <th scope="col">Feature B</th>
              <th scope="col">Evidence</th>
              <th scope="col">Population</th>
              <th scope="col">Known (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (e of rows(); track e.id) {
              <tr [attr.data-testid]="'fc-eq-row-' + e.id">
                <td>
                  <a [routerLink]="[area, 'entries', e.entryIdA]"
                    ><code>{{ e.featureKeyA }}</code></a
                  >
                </td>
                <td>
                  <a [routerLink]="[area, 'entries', e.entryIdB]"
                    ><code>{{ e.featureKeyB }}</code></a
                  >
                </td>
                <td>
                  {{ text(e) }}
                  @if (e.renamed) {
                    <span class="pill tone-info">renamed copy</span>
                  }
                </td>
                <td class="small">
                  @if (e.symbol) {
                    {{ e.symbol }} {{ e.timeframe }} · {{ day(e.populationFromUtc) }}..{{
                      day(e.populationToUtc)
                    }}
                    · {{ e.rows }} rows
                  } @else {
                    the definition itself
                  }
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
        <span class="small">Page {{ page() }} · {{ total() }} equivalence(s)</span>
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
export class FeatureEquivalencesPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = FC_AREA;
  readonly utc = utc;
  readonly size = PAGE;
  featureKey = '';
  method = '';
  asOf = '';
  renamedOnly = false;
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<FeatureEquivalence>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  /** The catalogue's last equivalence scan: undefined = not read (unknown), null = no scan has run. */
  readonly lastScan = signal<string | null | undefined>(undefined);
  /** An empty page is "novel" only when a scan ran; otherwise it says nothing about novelty. */
  readonly emptyText = computed(() => {
    const s = this.lastScan();
    if (s === null)
      return 'No equivalence for this filter — and no equivalence scan has run yet, so this says nothing about novelty.';
    if (s === undefined)
      return 'No equivalence for this filter. Whether a scan has run is unknown (the status could not be read), so this does not show the features are novel.';
    return `No equivalence for this filter on the populations scanned (last scan ${utc(s)}).`;
  });

  ngOnInit(): void {
    const k = this.route?.snapshot.queryParamMap.get('featureKey');
    if (k) this.featureKey = k.slice(0, 300);
    this.load();
    this.readScan();
    if (this.activity) {
      const sub = this.activity.changes().subscribe(() => {
        this.load(true);
        this.readScan();
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  private readScan(): void {
    this.api.status().subscribe({
      next: (r) =>
        this.lastScan.set(r?.status && r.data ? (r.data.lastScanAtUtc ?? null) : undefined),
      error: () => this.lastScan.set(undefined),
    });
  }

  text(e: FeatureEquivalence): string {
    return equivalenceText(e.method, e.statistic, e.inverse);
  }

  day(iso: string | null): string {
    return iso ? iso.slice(0, 10) : '—';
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
      .equivalences({
        featureKey: this.featureKey.trim() || null,
        method: this.method || null,
        renamedOnly: this.renamedOnly,
        asOf: isoOf(this.asOf),
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the filter.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the equivalences.'));
        },
      });
  }
}
