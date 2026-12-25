import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkKpiStripComponent,
  RkMiniChartComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { MiAsofComponent } from '../../components/mi-asof/mi-asof.component';
import { MiConfusionHeatmapComponent } from '../../components/mi-confusion-heatmap/mi-confusion-heatmap.component';
import { MiLimitsComponent } from '../../components/mi-limits/mi-limits.component';
import { MiOffNoticeComponent } from '../../components/mi-off-notice/mi-off-notice.component';
import { errorRateBars } from '../../model/market-charts';
import {
  MARKET_AREA,
  brier,
  emptyWords,
  errorRateText,
  pct,
  shortVersion,
} from '../../model/market-logic';
import { MarketApiService } from '../../services/market-api.service';
import { MarketStatusStore } from '../../services/market-status.store';
import type { RegimeVersionSummary } from '../../types/market.types';

/**
 * Classifier versions (`GET classifier-versions?asOf`): which detector versions ran here, in what order, and is the
 * current one more often wrong than its predecessor? Error rates are the engine's, ALWAYS with their counts ("6 of 50
 * scorable"); no interval is computed (owner decision O1). A version with nothing scorable is "not scorable", not 0 %.
 */
@Component({
  selector: 'app-mi-classifiers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkKpiStripComponent,
    RkMiniChartComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    MiAsofComponent,
    MiConfusionHeatmapComponent,
    MiLimitsComponent,
    MiOffNoticeComponent,
  ],
  styleUrls: ['../../styles/mi.scss'],
  template: `
    <div class="stack" data-testid="mi-classifiers">
      <mi-off-notice subject="detector judgements" />
      <div class="toolbar">
        <mi-asof [asOf]="asOf()" (asOfChange)="setAsOf($event)" />
        <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="load()" />
      </div>

      @if (state().status === 'loading') {
        <rk-skeleton shape="kpis" [count]="4" label="Loading the classifier versions…" />
        <rk-skeleton shape="table" [count]="4" />
      } @else if (state().status === 'ready') {
        <rk-kpi-strip
          [kpis]="kpis()"
          [asOf]="asOf() ?? undefined"
          [source]="
            'engine GET market-intelligence/classifier-versions' +
            (asOf() ? ' · as known at ' + stamp(asOf()) : '')
          "
          label="Classifier versions at a glance"
        />

        <rk-section
          title="Error rate by version"
          hint="Judged against the conditions realised over 3 bars. Counts only — the engine sends no interval."
          testId="mi-cls-chart"
        >
          <rk-mini-chart
            title="Error rate by version"
            unit="% of scorable classifications"
            note="first-seen order · each bar labelled errors of scorable"
            [options]="chart().options"
            [table]="chart().table"
            emptyMessage="No version has been judged yet."
          />
        </rk-section>

        <rk-section
          title="Versions"
          [count]="rows().length"
          countNoun="versions"
          [flush]="true"
          testId="mi-cls-versions"
        >
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Classifier versions table — scrolls sideways"
          >
            <table class="rk-table" data-testid="mi-cls-table">
              <caption class="sr-only">Classifier versions, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Classifier</th>
                  <th scope="col">First seen (UTC)</th>
                  <th scope="col">Last seen (UTC)</th>
                  <th scope="col">Previous</th>
                  <th scope="col" class="num">Classifications</th>
                  <th scope="col" class="num">Scorable</th>
                  <th scope="col" class="num">Errors</th>
                  <th scope="col" class="num">Error rate</th>
                  <th scope="col" class="num">Brier-style (lower is better)</th>
                </tr>
              </thead>
              <tbody>
                @for (v of rows(); track v.classifierVersion) {
                  <tr [attr.data-testid]="'mi-cls-row-' + $index">
                    <th scope="row">
                      <a
                        class="mono"
                        [routerLink]="[area, 'classifiers', 'errors']"
                        [queryParams]="{ version: v.classifierVersion }"
                        [attr.title]="v.classifierVersion"
                        >{{ short(v.classifierVersion) }}</a
                      >
                      @if (v.classifierVersion === current()) {
                        <rk-chip tone="accent" label="in use" size="sm" />
                      }
                    </th>
                    <td>{{ v.classifier }}</td>
                    <td>{{ stamp(v.firstSeenUtc).replace(' UTC', '') }}</td>
                    <td>{{ stamp(v.lastSeenUtc).replace(' UTC', '') }}</td>
                    <td>
                      @if (v.previousVersion) {
                        <a
                          class="mono"
                          [routerLink]="[area, 'classifiers', 'errors']"
                          [queryParams]="{ version: v.previousVersion }"
                          >{{ short(v.previousVersion) }}</a
                        >
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td class="num">{{ num(v.classifications) }}</td>
                    <td class="num">{{ num(v.scorable) }}</td>
                    <td class="num">{{ num(v.errors) }}</td>
                    <td class="num" [attr.data-testid]="'mi-cls-rate-' + $index">{{ rate(v) }}</td>
                    <td class="num">{{ brier(v.meanErrorMeasure) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </rk-section>

        <rk-section
          title="Confusion: predicted → realised"
          hint="Over scorable classifications only. Rows: what the detector said; columns: what was realised; the diagonal is right."
          testId="mi-cls-confusion"
        >
          <div rkToolbar class="toolbar">
            <label class="f"
              >Version
              <select
                class="input input-sm"
                name="cv"
                [(ngModel)]="picked"
                data-testid="mi-cls-pick"
              >
                @for (v of rows(); track v.classifierVersion) {
                  <option [value]="v.classifierVersion">{{ short(v.classifierVersion) }}</option>
                }
              </select>
            </label>
            <label class="f check"
              ><input
                type="checkbox"
                name="side"
                [(ngModel)]="sideBySide"
                data-testid="mi-cls-side"
              />
              Beside its previous version</label
            >
          </div>
          <div class="pair">
            <mi-confusion-heatmap
              [confusion]="pickedRow()?.confusion"
              [title]="'Confusion — ' + short(pickedRow()?.classifierVersion)"
              testId="mi-cls-heatmap"
            />
            @if (sideBySide && previousRow(); as p) {
              <mi-confusion-heatmap
                [confusion]="p.confusion"
                [title]="'Confusion — ' + short(p.classifierVersion) + ' (previous)'"
                testId="mi-cls-heatmap-prev"
              />
            }
          </div>
        </rk-section>
      } @else if (state().status === 'empty') {
        <rk-state status="empty" [title]="emptyText().title" [message]="emptyText().message" />
      } @else {
        <rk-state
          [panel]="state()"
          permission="smx.read"
          why="reading the classifier versions needs it"
          (retry)="load()"
        />
      }

      <mi-limits [text]="store?.status()?.dataLimits" />
    </div>
  `,
})
export class MiClassifiersPageComponent implements OnInit {
  private readonly api = inject(MarketApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly theme = inject(ThemeService, { optional: true });
  readonly store = inject(MarketStatusStore, { optional: true });

  readonly area = MARKET_AREA;
  readonly stamp = utcStamp;
  readonly num = num;
  readonly brier = brier;
  readonly short = shortVersion;
  rate(v: RegimeVersionSummary): string {
    return errorRateText(v.errors, v.scorable, v.errorRate);
  }

  readonly asOf = signal<string | null>(null);
  readonly state = signal<PanelState<RegimeVersionSummary[]>>(LOADING);
  picked = '';
  sideBySide = false;

  readonly current = computed(() => this.store?.status()?.currentClassifierVersion ?? null);
  /** Newest first (the engine sends first-seen order; a version never seen sorts last). */
  readonly rows = computed(() =>
    [...(this.state().data ?? [])].sort((a, b) =>
      (b.firstSeenUtc ?? '').localeCompare(a.firstSeenUtc ?? ''),
    ),
  );
  readonly chart = computed(() =>
    errorRateBars(this.state().data ?? [], this.theme?.theme() === 'dark'),
  );
  readonly currentRow = computed(
    () => this.rows().find((v) => v.classifierVersion === this.current()) ?? this.rows()[0] ?? null,
  );
  previousRow(): RegimeVersionSummary | null {
    const p = this.pickedRow()?.previousVersion;
    return p ? (this.rows().find((v) => v.classifierVersion === p) ?? null) : null;
  }
  pickedRow(): RegimeVersionSummary | null {
    return this.rows().find((v) => v.classifierVersion === this.picked) ?? this.currentRow();
  }
  readonly emptyText = computed(() =>
    emptyWords(
      this.store?.off() ?? null,
      'No classification has been judged yet. The analysis pass judges each classification once its 3-bar horizon has closed (every 15 min while on).',
    ),
  );

  readonly kpis = computed<RkKpi[]>(() => {
    const c = this.currentRow();
    const prev = c?.previousVersion
      ? this.rows().find((v) => v.classifierVersion === c.previousVersion)
      : null;
    return [
      { label: 'Versions seen', value: num(this.rows().length), caption: 'in this organisation' },
      {
        label: 'Current error rate',
        value: c && c.scorable ? pct(c.errorRate) : null,
        caption: c
          ? `${num(c.errors)} of ${num(c.scorable)} scorable · ${shortVersion(c.classifierVersion)}`
          : 'no current version',
        testId: 'mi-cls-kpi-current',
      },
      {
        label: 'Previous error rate',
        value: prev && prev.scorable ? pct(prev.errorRate) : null,
        caption: prev
          ? `${num(prev.errors)} of ${num(prev.scorable)} scorable`
          : 'no previous version',
      },
      {
        label: 'Brier-style (current)',
        value: c ? brier(c.meanErrorMeasure) : null,
        caption: 'mean, lower is better (0..1)',
      },
    ];
  });

  ngOnInit(): void {
    this.store?.ensure();
    const a = asOfIso(this.route?.snapshot.queryParamMap.get('asOf'));
    if (a) this.asOf.set(a);
    this.load();
  }

  setAsOf(a: string | null): void {
    this.asOf.set(a);
    void this.router.navigate([], {
      relativeTo: this.route ?? undefined,
      queryParams: { asOf: a },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.load();
  }

  load(): void {
    this.state.set(LOADING);
    this.api.classifierVersions(this.asOf()).subscribe({
      next: (r) => {
        this.state.set(envelopeState(r, 'The engine refused the classifier versions.'));
      },
      error: (e) => this.state.set(failureState(e, 'Could not load the classifier versions.')),
    });
  }
}
