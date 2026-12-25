import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { ThemeService } from '@core/theme/theme.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkMiniChartComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  utcStamp,
  type RkFact,
  type RkState,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { MiAsofComponent } from '../../components/mi-asof/mi-asof.component';
import { MiLimitsComponent } from '../../components/mi-limits/mi-limits.component';
import { MiOffNoticeComponent } from '../../components/mi-off-notice/mi-off-notice.component';
import { MiRegimeChipComponent } from '../../components/mi-regime-chip/mi-regime-chip.component';
import { predictedRealisedBands } from '../../model/market-charts';
import {
  MARKET_AREA,
  brier,
  emptyWords,
  errorRateText,
  pct,
  shortVersion,
} from '../../model/market-logic';
import { MarketActivityService } from '../../services/market-activity.service';
import { MarketApiService } from '../../services/market-api.service';
import { MarketStatusStore } from '../../services/market-status.store';
import {
  MARKET_REGIMES,
  type RegimeDetectorError,
  type RegimeVersionSummary,
} from '../../types/market.types';

function resultState(e: RegimeDetectorError): RkState {
  if (e.realised === null)
    return {
      tone: 'neutral',
      label: 'unscorable',
      hint: e.conditions?.unscorableReason ?? undefined,
    };
  return e.isError ? { tone: 'bad', label: 'wrong' } : { tone: 'ok', label: 'right' };
}

/**
 * Detector error history (`/classifiers/errors?version=&symbol=&errorsOnly=&from=&to=&asOf=`): when and on which symbols
 * this version was wrong, by how much, and what actually happened. Header from the version's row of
 * `classifier-versions` (no single-version endpoint; exact match); rows from `detector-errors/list` (default window:
 * the last 30 days by window start). One judgement per classification, never per consumer. Since gap G3 it also filters
 * by `classificationKey`, the predicted / realised label, and the classifications an account, a signal or a strategy
 * USED; each row's "used by" link opens exactly that classification's records (`records?classificationKey=`).
 */
@Component({
  selector: 'app-mi-detector-errors',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkMiniChartComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    MiAsofComponent,
    MiLimitsComponent,
    MiOffNoticeComponent,
    MiRegimeChipComponent,
  ],
  styleUrls: ['../../styles/mi.scss'],
  template: `
    <rk-page-shell
      eyebrow="Classifier version"
      [title]="version() || 'All versions'"
      [trail]="[
        { label: 'Classifier versions', route: [area, 'classifiers'] },
        { kind: 'Version', label: version() ? short(version()) : 'all' },
      ]"
      [asOf]="asOf() ?? undefined"
      [source]="
        'engine GET market-intelligence/detector-errors/list' +
        (asOf() ? ' · as known at ' + stamp(asOf()) : '')
      "
      testId="mi-errors"
      titleTestId="mi-errors-title"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="loadAll()" />
      </ng-container>
      <div rkNotice><mi-off-notice subject="detector judgements" /></div>

      @if (version()) {
        <rk-section title="This version" testId="mi-errors-summary">
          @if (summary(); as v) {
            <rk-fact-grid [facts]="summaryFacts()" [columns]="4" />
          } @else if (versions().status === 'loading') {
            <rk-skeleton shape="facts" [count]="6" />
          } @else if (versions().status === 'ready' || versions().status === 'empty') {
            <p class="muted small" data-testid="mi-errors-no-summary">
              The engine lists no summary for this exact version{{
                asOf() ? ' as of ' + stamp(asOf()) : ''
              }}.
            </p>
          } @else {
            <rk-state [panel]="versions()" [compact]="true" (retry)="loadVersions()" />
          }
        </rk-section>
      }

      <rk-section title="Filters" testId="mi-errors-filters">
        <form
          class="toolbar"
          (submit)="$event.preventDefault(); apply()"
          aria-label="Filter the judgements"
        >
          <label class="f"
            >Symbol<input
              class="input input-sm"
              name="symbol"
              [(ngModel)]="f.symbol"
              data-testid="mi-errors-symbol"
          /></label>
          <label class="f check"
            ><input
              type="checkbox"
              name="eo"
              [(ngModel)]="f.errorsOnly"
              data-testid="mi-errors-only"
            />
            Errors only</label
          >
          <label class="f"
            >Predicted
            <select
              class="input input-sm"
              name="pred"
              [(ngModel)]="f.regime"
              data-testid="mi-errors-regime"
            >
              <option value="">any</option>
              @for (g of regimes; track g) {
                <option [value]="g">{{ g }}</option>
              }
            </select>
          </label>
          <label class="f"
            >Realised
            <select
              class="input input-sm"
              name="real"
              [(ngModel)]="f.realised"
              data-testid="mi-errors-realised"
            >
              <option value="">any</option>
              @for (g of regimes; track g) {
                <option [value]="g">{{ g }}</option>
              }
            </select>
          </label>
          <label class="f"
            >Used by account<input
              class="input input-sm"
              name="acct"
              inputmode="numeric"
              [(ngModel)]="f.tradingAccountId"
              data-testid="mi-errors-account"
          /></label>
          <label class="f"
            >Used by signal<input
              class="input input-sm"
              name="sig"
              inputmode="numeric"
              [(ngModel)]="f.tradeSignalId"
              data-testid="mi-errors-signal"
          /></label>
          <label class="f"
            >Used by strategy<input
              class="input input-sm"
              name="sid"
              inputmode="numeric"
              [(ngModel)]="f.strategyId"
              data-testid="mi-errors-strategy"
          /></label>
          <label class="f"
            >Classification key<input
              class="input input-sm mono"
              name="ck"
              [(ngModel)]="f.classificationKey"
              data-testid="mi-errors-classification"
          /></label>
          <label class="f"
            >From (UTC)<input
              type="datetime-local"
              class="input input-sm"
              name="from"
              [(ngModel)]="f.from"
          /></label>
          <label class="f"
            >To (UTC)<input
              type="datetime-local"
              class="input input-sm"
              name="to"
              [(ngModel)]="f.to"
          /></label>
          <button type="submit" class="btn btn-sm btn-primary" data-testid="mi-errors-apply"
            >Apply</button
          >
          @if (problem()) {
            <span class="err" role="alert">{{ problem() }}</span>
          }
        </form>
        <p class="clock">
          Window:
          {{
            f.from || f.to
              ? 'as filtered'
              : f.classificationKey
                ? 'the classification’s own'
                : 'the last 30 days by window start'
          }}
        </p>
        <mi-asof [asOf]="asOf()" (asOfChange)="setAsOf($event)" />
      </rk-section>

      <rk-section
        title="Predicted vs realised"
        hint="Two lanes over time — what the detector said and what was realised — each segment one judgement's 3-bar window."
        testId="mi-errors-bands"
      >
        @if (!applied()) {
          <p class="muted small">Pick a symbol to see the predicted and realised bands.</p>
        } @else if (state().status !== 'loading') {
          <rk-mini-chart
            title="Predicted vs realised"
            unit="window (UTC)"
            [note]="
              'from the ' +
              rows().length +
              ' judgements on this page · ▲ = wrong · hollow = unscorable'
            "
            [options]="bands().options"
            [table]="bands().table"
            emptyMessage="No judgements in this window for this version."
            height="150px"
          />
        }
      </rk-section>

      <rk-section
        title="Judgements"
        [count]="total()"
        countNoun="judgements"
        [flush]="true"
        testId="mi-errors-table-section"
      >
        @if (state().status === 'loading') {
          <rk-skeleton shape="table" [count]="8" />
        } @else if (state().status === 'ready') {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Detector judgements table — scrolls sideways"
          >
            <table class="rk-table" data-testid="mi-errors-table">
              <caption class="sr-only">Detector judgements, newest window first</caption>
              <thead>
                <tr>
                  <th scope="col">Window (UTC)</th>
                  <th scope="col">Symbol · TF</th>
                  @if (!version()) {
                    <th scope="col">Version</th>
                  }
                  <th scope="col">Predicted</th>
                  <th scope="col" class="num">Confidence</th>
                  <th scope="col">Realised</th>
                  <th scope="col">Result</th>
                  <th scope="col" class="num">Brier-style</th>
                  <th scope="col">Used by</th>
                  <th scope="col">Conditions</th>
                  <th scope="col">Known at (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (e of rows(); track e.id) {
                  <tr [attr.data-testid]="'mi-err-row-' + e.id">
                    <td
                      >{{ stamp(e.windowFromUtc).replace(' UTC', '') }} –
                      {{ stamp(e.windowToUtc).slice(-9).replace(' UTC', '') }}</td
                    >
                    <td>{{ e.symbol }} · {{ e.timeframe }}</td>
                    @if (!version()) {
                      <td>
                        <a
                          class="mono"
                          [routerLink]="[area, 'classifiers', 'errors']"
                          [queryParams]="{ version: e.classifierVersion }"
                          >{{ short(e.classifierVersion) }}</a
                        >
                      </td>
                    }
                    <td><mi-regime-chip [regime]="e.predicted" size="sm" /></td>
                    <td class="num">{{ pct(e.predictedConfidence) }}</td>
                    <td [attr.data-testid]="'mi-err-realised-' + e.id">
                      <mi-regime-chip [regime]="e.realised" size="sm" noneText="unscorable" />
                      @if (e.realised === null && e.conditions?.unscorableReason) {
                        <span class="muted small"> {{ e.conditions?.unscorableReason }}</span>
                      }
                    </td>
                    <td><rk-chip [state]="result(e)" size="sm" /></td>
                    <td class="num">{{ brier(e.errorMeasure) }}</td>
                    <td>
                      <a
                        [routerLink]="[area, 'records']"
                        [queryParams]="usedBy(e)"
                        [attr.data-testid]="'mi-err-used-by-' + e.id"
                        [attr.aria-label]="
                          num(e.recordCount) + ' records that used this classification'
                        "
                        >{{ num(e.recordCount) }} records</a
                      >
                    </td>
                    <td>
                      <details>
                        <summary>conditions</summary>
                        <dl class="small" style="margin: 4px 0 0">
                          <dt class="f">Efficiency ratio</dt
                          ><dd>{{ n3(e.conditions?.realised?.efficiencyRatio) }}</dd>
                          <dt class="f">Volatility ratio</dt
                          ><dd>{{ n3(e.conditions?.realised?.volatilityRatio) }}</dd>
                          <dt class="f">Bearish share</dt
                          ><dd>{{ pct(e.conditions?.realised?.bearishShare) }}</dd>
                          <dt class="f">Bars</dt
                          ><dd
                            >{{ n0(e.conditions?.realised?.bars) }} of
                            {{ n0(e.conditions?.horizonBars) }}</dd
                          >
                          <dt class="f">ATR at prediction</dt
                          ><dd>{{ n5(e.conditions?.predicted?.atr) }}</dd>
                        </dl>
                      </details>
                    </td>
                    <td>{{ stamp(e.knownAtUtc).replace(' UTC', '') }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager" style="padding: 8px 14px 10px">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
              >Previous</button
            >
            <span>Page {{ page() }} of {{ pages() }} · {{ num(total()) }} judgements</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
              >Next</button
            >
          </div>
        } @else if (state().status === 'empty') {
          <div style="padding: 0 14px 10px">
            <rk-state status="empty" [title]="emptyText().title" [message]="emptyText().message" />
          </div>
        } @else {
          <div style="padding: 0 14px 10px">
            <rk-state
              [panel]="state()"
              permission="smx.read"
              why="reading detector judgements needs it"
              (retry)="load()"
            />
          </div>
        }
      </rk-section>

      <mi-limits [text]="store?.status()?.dataLimits" />
    </rk-page-shell>
  `,
})
export class MiDetectorErrorsPageComponent implements OnInit {
  private readonly api = inject(MarketApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly theme = inject(ThemeService, { optional: true });
  readonly store = inject(MarketStatusStore, { optional: true });

  readonly area = MARKET_AREA;
  readonly stamp = utcStamp;
  readonly num = num;
  readonly pct = pct;
  readonly brier = brier;
  readonly short = shortVersion;
  readonly result = resultState;
  readonly size = 50;
  n0 = (v: number | null | undefined) => num(v ?? null);
  n3 = (v: number | null | undefined) => num(v ?? null, 3);
  n5 = (v: number | null | undefined) => num(v ?? null, 5);

  readonly regimes = MARKET_REGIMES;
  f = {
    symbol: '',
    errorsOnly: false,
    regime: '',
    realised: '',
    tradingAccountId: '',
    tradeSignalId: '',
    strategyId: '',
    classificationKey: '',
    from: '',
    to: '',
  };
  readonly version = signal('');
  readonly asOf = signal<string | null>(null);
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly applied = signal('');
  readonly state = signal<PanelState<PagedData<RegimeDetectorError>>>(LOADING);
  readonly versions = signal<PanelState<RegimeVersionSummary[]>>(IDLE);

  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size)));
  readonly bands = computed(() =>
    predictedRealisedBands(this.rows(), this.theme?.theme() === 'dark'),
  );
  readonly summary = computed(
    () => (this.versions().data ?? []).find((v) => v.classifierVersion === this.version()) ?? null,
  );
  readonly summaryFacts = computed<RkFact[]>(() => {
    const v = this.summary();
    if (!v) return [];
    return [
      { label: 'Classifier', value: v.classifier },
      { label: 'First seen', value: v.firstSeenUtc ? utcStamp(v.firstSeenUtc) : null },
      { label: 'Last seen', value: v.lastSeenUtc ? utcStamp(v.lastSeenUtc) : null },
      { label: 'Previous', value: v.previousVersion, mono: true, empty: 'none (first version)' },
      { label: 'Judged', value: num(v.classifications), aside: `${num(v.scorable)} scorable` },
      { label: 'Errors', value: num(v.errors) },
      {
        label: 'Error rate',
        value: errorRateText(v.errors, v.scorable, v.errorRate),
        testId: 'mi-errors-rate',
      },
      { label: 'Brier-style (mean)', value: brier(v.meanErrorMeasure), aside: 'lower is better' },
    ];
  });
  readonly emptyText = computed(() =>
    emptyWords(this.store?.off() ?? null, 'No judgements in this window for this version.'),
  );

  constructor() {
    inject(MarketActivityService, { optional: true })
      ?.changes('errors')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (!this.asOf() && this.page() === 1) this.load();
      });
  }

  ngOnInit(): void {
    this.store?.ensure();
    const q = this.route?.snapshot.queryParamMap;
    this.version.set(q?.get('version') ?? '');
    const regime = (k: string) =>
      (MARKET_REGIMES as readonly string[]).includes(q?.get(k) ?? '') ? q!.get(k)! : '';
    this.f = {
      symbol: q?.get('symbol') ?? '',
      errorsOnly: q?.get('errorsOnly') === 'true',
      regime: regime('regime'),
      realised: regime('realised'),
      tradingAccountId: q?.get('tradingAccountId') ?? '',
      tradeSignalId: q?.get('tradeSignalId') ?? '',
      strategyId: q?.get('strategyId') ?? '',
      classificationKey: q?.get('classificationKey') ?? '',
      from: q?.get('from') ? new Date(q.get('from')!).toISOString().slice(0, 16) : '',
      to: q?.get('to') ? new Date(q.get('to')!).toISOString().slice(0, 16) : '',
    };
    const a = asOfIso(q?.get('asOf'));
    if (a) this.asOf.set(a);
    this.loadAll();
  }

  loadAll(): void {
    if (this.version()) this.loadVersions();
    this.load();
  }

  /** Exactly the records that used this classification (gap G3), as known at the same as-of. */
  usedBy(e: RegimeDetectorError): Record<string, string> {
    const q: Record<string, string> = { classificationKey: e.classificationKey };
    if (this.asOf()) q['asOf'] = this.asOf()!;
    return q;
  }

  apply(): void {
    this.page.set(1);
    if (this.load()) this.writeUrl();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  setAsOf(a: string | null): void {
    this.asOf.set(a);
    this.writeUrl();
    this.loadAll();
  }

  private writeUrl(): void {
    void this.router.navigate([], {
      relativeTo: this.route ?? undefined,
      replaceUrl: true,
      queryParams: {
        version: this.version() || null,
        symbol: this.f.symbol.trim().toUpperCase() || null,
        errorsOnly: this.f.errorsOnly ? true : null,
        regime: this.f.regime || null,
        realised: this.f.realised || null,
        tradingAccountId: this.f.tradingAccountId.trim() || null,
        tradeSignalId: this.f.tradeSignalId.trim() || null,
        strategyId: this.f.strategyId.trim() || null,
        classificationKey: this.f.classificationKey.trim() || null,
        from: asOfIso(this.f.from),
        to: asOfIso(this.f.to),
        asOf: this.asOf(),
      },
    });
  }

  loadVersions(): void {
    this.versions.set(LOADING);
    this.api.classifierVersions(this.asOf()).subscribe({
      next: (r) => this.versions.set(envelopeState(r, 'The engine refused the versions.')),
      error: (e) => this.versions.set(failureState(e, 'Could not load the versions.')),
    });
  }

  load(): boolean {
    if ((this.f.from && !asOfIso(this.f.from)) || (this.f.to && !asOfIso(this.f.to))) {
      this.problem.set('The window is not a valid date and time.');
      return false;
    }
    const ids = [this.f.tradingAccountId, this.f.tradeSignalId, this.f.strategyId].map((v) =>
      v.trim(),
    );
    if (ids.some((v) => v && positiveId(v) === null)) {
      this.problem.set('Account, signal and strategy ids are positive whole numbers.');
      return false;
    }
    const [acct, sig, sid] = ids;
    this.problem.set(null);
    const symbol = this.f.symbol.trim().toUpperCase();
    this.applied.set(symbol);
    this.state.set(LOADING);
    this.api
      .detectorErrors({
        classifierVersion: this.version() || null,
        symbol: symbol || null,
        errorsOnly: this.f.errorsOnly,
        regime: this.f.regime || null,
        realised: this.f.realised || null,
        tradingAccountId: acct ? positiveId(acct) : null,
        tradeSignalId: sig ? positiveId(sig) : null,
        strategyId: sid ? positiveId(sid) : null,
        classificationKey: this.f.classificationKey.trim() || null,
        from: asOfIso(this.f.from),
        to: asOfIso(this.f.to),
        asOf: this.asOf(),
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          this.state.set(
            envelopeState(r, 'The engine refused the judgements.', (d) => !d?.data?.length),
          );
        },
        error: (e) => this.state.set(failureState(e, 'Could not load the judgements.')),
      });
    return true;
  }
}
