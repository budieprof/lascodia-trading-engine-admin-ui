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
  RkMiniChartComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  utcStamp,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { MiAsofComponent } from '../../components/mi-asof/mi-asof.component';
import { MiLimitsComponent } from '../../components/mi-limits/mi-limits.component';
import { MiOffNoticeComponent } from '../../components/mi-off-notice/mi-off-notice.component';
import { MiRegimeChipComponent } from '../../components/mi-regime-chip/mi-regime-chip.component';
import { recordBands } from '../../model/market-charts';
import {
  MARKET_AREA,
  agreementOf,
  consumerLabel,
  emptyWords,
  methodLabel,
  modeState,
  pct,
  shortVersion,
  staleState,
  stalenessText,
  strategyLabel,
} from '../../model/market-logic';
import { MarketActivityService } from '../../services/market-activity.service';
import { MarketApiService } from '../../services/market-api.service';
import { MarketStatusStore } from '../../services/market-status.store';
import {
  MARKET_REGIMES,
  MI_TIMEFRAMES,
  type RegimeConsumer,
  type RegimeRecord,
} from '../../types/market.types';

const SIZES = [50, 100, 200] as const;

/**
 * Regime history (`/records`): for this symbol, resolution, strategy or model, which label did each consumer act on, how
 * sure and how fresh was it, and has anything since disagreed? `GET regime-records/list` (default window: the last 7
 * days; newest first); every filter and the page live in the query string. Since gap G3 the engine filters by
 * `classificationKey` (exactly one classification — a detector error's "used by" link; no default window then),
 * `tradingAccountId`, `tradeSignalId` and the recorded `regime`, so links land on exactly the records they name. The band
 * strip needs ONE symbol + timeframe and is drawn only from the rows on this page (a sample, labelled as such).
 */
@Component({
  selector: 'app-mi-records',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkMiniChartComponent,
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
    <div class="stack" data-testid="mi-records">
      <mi-off-notice subject="decision records" />

      <rk-section
        title="Regime history"
        [count]="total()"
        countNoun="records"
        hint="One row per point-in-time use of a regime label by one consumer, kept as it was. Later views ride beside it."
        testId="mi-rec-filters"
      >
        <div rkToolbar class="toolbar">
          <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="load()" />
        </div>
        <form
          class="toolbar"
          (submit)="$event.preventDefault(); apply()"
          aria-label="Filter the records"
        >
          <label class="f"
            >Symbol<input
              class="input input-sm"
              name="symbol"
              [(ngModel)]="f.symbol"
              placeholder="EURUSD"
              data-testid="mi-rec-symbol"
          /></label>
          <label class="f"
            >Timeframe
            <select
              class="input input-sm"
              name="tf"
              [(ngModel)]="f.timeframe"
              data-testid="mi-rec-timeframe"
            >
              <option value="">any</option>
              @for (t of timeframes; track t) {
                <option [value]="t">{{ t }}</option>
              }
            </select>
          </label>
          <label class="f"
            >Consumer
            <select
              class="input input-sm"
              name="consumer"
              [(ngModel)]="f.consumer"
              data-testid="mi-rec-consumer"
            >
              <option value="">any consumer</option>
              @for (c of consumers(); track c.key) {
                <option [value]="c.key">{{ label(c.key) }}</option>
              }
              @if (f.consumer && !knownConsumer(f.consumer)) {
                <option [value]="f.consumer">{{ f.consumer }}</option>
              }
            </select>
          </label>
          <label class="f"
            >Strategy id<input
              class="input input-sm"
              name="sid"
              inputmode="numeric"
              [(ngModel)]="f.strategyId"
              data-testid="mi-rec-strategy"
          /></label>
          <label class="f"
            >Model id<input
              class="input input-sm"
              name="mid"
              inputmode="numeric"
              [(ngModel)]="f.modelId"
              data-testid="mi-rec-model"
          /></label>
          <label class="f"
            >Classifier version<input
              class="input input-sm mono"
              name="ver"
              [(ngModel)]="f.classifierVersion"
              data-testid="mi-rec-version"
          /></label>
          <label class="f"
            >Regime
            <select
              class="input input-sm"
              name="regime"
              [(ngModel)]="f.regime"
              data-testid="mi-rec-regime"
            >
              <option value="">any label</option>
              @for (g of regimes; track g) {
                <option [value]="g">{{ g }}</option>
              }
            </select>
          </label>
          <details
            class="more"
            [open]="
              !!(f.from || f.to || f.tradingAccountId || f.tradeSignalId || f.classificationKey)
            "
          >
            <summary
              >More filters (window{{
                f.from || f.to
                  ? ''
                  : f.classificationKey
                    ? ': the classification’s own'
                    : ': last 7 days'
              }})</summary
            >
            <div class="toolbar">
              <label class="f"
                >Account id<input
                  class="input input-sm"
                  name="acct"
                  inputmode="numeric"
                  [(ngModel)]="f.tradingAccountId"
                  data-testid="mi-rec-account"
              /></label>
              <label class="f"
                >Signal id<input
                  class="input input-sm"
                  name="sig"
                  inputmode="numeric"
                  [(ngModel)]="f.tradeSignalId"
                  data-testid="mi-rec-signal"
              /></label>
              <label class="f"
                >Classification key<input
                  class="input input-sm mono"
                  name="ck"
                  [(ngModel)]="f.classificationKey"
                  data-testid="mi-rec-classification"
              /></label>
              <label class="f"
                >From (UTC)<input
                  type="datetime-local"
                  class="input input-sm"
                  name="from"
                  [(ngModel)]="f.from"
                  data-testid="mi-rec-from"
              /></label>
              <label class="f"
                >To (UTC)<input
                  type="datetime-local"
                  class="input input-sm"
                  name="to"
                  [(ngModel)]="f.to"
                  data-testid="mi-rec-to"
              /></label>
            </div>
          </details>
          <button type="submit" class="btn btn-sm btn-primary" data-testid="mi-rec-apply"
            >Apply</button
          >
          @if (problem()) {
            <span class="err" role="alert" data-testid="mi-rec-problem">{{ problem() }}</span>
          }
        </form>
        <mi-asof [asOf]="asOf()" (asOfChange)="setAsOf($event)" />
      </rk-section>

      @if (state().status === 'error' && state().message) {
        <!-- -11: the engine's own words (an unknown timeframe or consumer), never an empty list. -->
        <rk-state status="error" [message]="state().message" (retry)="load()" />
      }

      <rk-section
        title="Labels acted on, by consumer"
        hint="One lane per consumer on this page; a tick per record, coloured by regime; hollow = no classification; amber outline = stale."
        testId="mi-rec-bands"
      >
        @if (!singleMarket()) {
          <p class="muted small" data-testid="mi-rec-bands-hint"
            >Pick a symbol and timeframe to see the label bands.</p
          >
        } @else if (state().status === 'loading') {
          <rk-skeleton shape="chart" />
        } @else {
          <rk-mini-chart
            title="Labels acted on, by consumer"
            unit="decision time (UTC)"
            [note]="
              'from the ' +
              rows().length +
              ' records on this page (newest first); widen the page for more'
            "
            [options]="bands().options"
            [table]="bands().table"
            emptyMessage="No records in this window."
            height="200px"
            testId="mi-rec-band-chart"
          />
        }
      </rk-section>

      <rk-section
        title="Records"
        [count]="rows().length"
        countNoun="records on this page"
        [flush]="true"
        testId="mi-rec-table-section"
      >
        <div rkToolbar class="toolbar">
          <button
            type="button"
            class="btn btn-sm"
            [attr.aria-pressed]="more()"
            data-testid="mi-rec-more-cols"
            (click)="more.set(!more())"
          >
            {{ more() ? 'Fewer columns' : 'More columns' }}
          </button>
        </div>
        @if (state().status === 'loading') {
          <rk-skeleton shape="table" [count]="8" />
        } @else if (state().status === 'ready') {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Regime decision records table — scrolls sideways"
          >
            <table class="rk-table" data-testid="mi-rec-table">
              <caption class="sr-only">Regime decision records, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Decided (UTC)</th>
                  <th scope="col">Consumer</th>
                  <th scope="col">Subject</th>
                  <th scope="col">Symbol · TF</th>
                  <th scope="col">Regime</th>
                  <th scope="col" class="num">Confidence</th>
                  <th scope="col">Fresh</th>
                  <th scope="col">Version</th>
                  <th scope="col">Mode</th>
                  <th scope="col">Later views</th>
                  <th scope="col">Effect</th>
                  @if (more()) {
                    <th scope="col">Classified (UTC)</th>
                    <th scope="col">Signal</th>
                    <th scope="col">Account</th>
                    <th scope="col">Opportunity</th>
                    <th scope="col">Snapshot</th>
                    <th scope="col">Classification key</th>
                    <th scope="col">Known at (UTC)</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.id) {
                  <tr [attr.data-testid]="'mi-rec-row-' + r.id">
                    <td>
                      <a
                        [routerLink]="[area, 'records', r.id]"
                        [queryParams]="asOf() ? { asOf: asOf() } : {}"
                        [attr.data-testid]="'mi-rec-link-' + r.id"
                        [attr.aria-label]="'Record ' + r.id + ', decided ' + stamp(r.atUtc)"
                        >{{ stamp(r.atUtc).replace(' UTC', '') }}</a
                      >
                    </td>
                    <td class="wrap">
                      {{ label(r.consumerKey) }} <rk-chip [label]="r.consumerKind" size="sm" />
                    </td>
                    <td>
                      @if (r.strategyId) {
                        <a
                          [routerLink]="['/strategies', r.strategyId]"
                          [attr.data-testid]="'mi-rec-strategy-' + r.id"
                          >{{ sname(r) }}</a
                        >
                      } @else if (r.mlModelId) {
                        <a [routerLink]="['/ml-models', r.mlModelId]">Model #{{ r.mlModelId }}</a>
                      } @else if (r.tradingAccountId) {
                        <a [routerLink]="['/trading-accounts', r.tradingAccountId]"
                          >Account #{{ r.tradingAccountId }}</a
                        >
                      } @else {
                        {{ r.symbol }}
                      }
                    </td>
                    <td>{{ r.symbol }} · {{ r.timeframe }}</td>
                    <td><mi-regime-chip [regime]="r.regime" size="sm" /></td>
                    <td class="num">{{ pct(r.confidence) }}</td>
                    <td [attr.data-testid]="'mi-rec-fresh-' + r.id">
                      <span class="chips">
                        <span>{{ fresh(r) }}</span>
                        @if (stale(r); as st) {
                          <rk-chip [state]="st" size="sm" />
                        }
                      </span>
                    </td>
                    <td>
                      <a
                        class="mono"
                        [routerLink]="[area, 'classifiers', 'errors']"
                        [queryParams]="{ version: r.classifierVersion }"
                        [attr.title]="r.classifierVersion"
                        >{{ short(r.classifierVersion) }}</a
                      >
                    </td>
                    <td><rk-chip [state]="mode(r.mode)" size="sm" /></td>
                    <td [attr.data-testid]="'mi-rec-views-' + r.id">
                      <span class="chips">
                        @for (m of agreement(r).byMethod; track m.method) {
                          <rk-chip
                            kind="count"
                            size="sm"
                            [label]="method(m.method) + ' ' + m.count"
                          />
                        }
                        <rk-chip [state]="agreement(r).state" size="sm" />
                      </span>
                    </td>
                    <td class="wrap muted">{{ r.effect ?? '—' }}</td>
                    @if (more()) {
                      <td>{{ stamp(r.classifiedAtUtc).replace(' UTC', '') }}</td>
                      <td>
                        @if (r.tradeSignalId) {
                          <a [routerLink]="['/trade-signals', r.tradeSignalId]"
                            >#{{ r.tradeSignalId }}</a
                          >
                        } @else {
                          —
                        }
                      </td>
                      <td>
                        @if (r.tradingAccountId) {
                          <a [routerLink]="['/trading-accounts', r.tradingAccountId]"
                            >#{{ r.tradingAccountId }}</a
                          >
                        } @else {
                          —
                        }
                      </td>
                      <td class="mono">{{ r.opportunityId ?? '—' }}</td>
                      <td class="num">{{ r.snapshotId ?? '—' }}</td>
                      <td class="mono">{{ r.classificationKey }}</td>
                      <td>{{ stamp(r.knownAtUtc).replace(' UTC', '') }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="scroll-cue" style="padding: 0 14px"
            >The table scrolls sideways inside its frame (focus it and use the arrow keys).</p
          >
          <div class="pager" style="padding: 8px 14px 10px">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
              >Previous</button
            >
            <span>Page {{ page() }} of {{ pages() }} · {{ num(total()) }} records</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
              >Next</button
            >
            <label class="f check"
              >Per page
              <select
                class="input input-sm"
                name="size"
                [ngModel]="size()"
                (ngModelChange)="setSize($event)"
                data-testid="mi-rec-size"
              >
                @for (s of sizes; track s) {
                  <option [ngValue]="s">{{ s }}</option>
                }
              </select>
            </label>
          </div>
        } @else if (state().status === 'empty') {
          <div style="padding: 0 14px 10px">
            <rk-state
              status="empty"
              [title]="emptyText().title"
              [message]="emptyText().message"
              data-testid="mi-rec-empty"
            />
          </div>
        } @else if (state().status !== 'error') {
          <div style="padding: 0 14px 10px">
            <rk-state
              [panel]="state()"
              permission="smx.read"
              why="reading regime records needs it"
              (retry)="load()"
            />
          </div>
        }
      </rk-section>

      <mi-limits [text]="store?.status()?.dataLimits" />
    </div>
  `,
})
export class MiRecordsPageComponent implements OnInit {
  private readonly api = inject(MarketApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly theme = inject(ThemeService, { optional: true });
  readonly store = inject(MarketStatusStore, { optional: true });

  readonly area = MARKET_AREA;
  readonly timeframes = MI_TIMEFRAMES;
  readonly sizes = SIZES;
  readonly stamp = utcStamp;
  readonly num = num;
  readonly pct = pct;
  readonly label = consumerLabel;
  readonly method = methodLabel;
  readonly short = shortVersion;
  readonly mode = modeState;
  readonly fresh = stalenessText;
  readonly stale = staleState;
  readonly agreement = (r: RegimeRecord) => agreementOf(r.interpretations);
  readonly regimes = MARKET_REGIMES;
  sname = (r: RegimeRecord) =>
    strategyLabel(r.strategyId, r.strategyName, r.strategyNameState) ?? '';

  f = {
    symbol: '',
    timeframe: '',
    consumer: '',
    strategyId: '',
    modelId: '',
    classifierVersion: '',
    regime: '',
    tradingAccountId: '',
    tradeSignalId: '',
    classificationKey: '',
    from: '',
    to: '',
  };
  readonly asOf = signal<string | null>(null);
  readonly page = signal(1);
  readonly size = signal<number>(50);
  readonly more = signal(false);
  readonly problem = signal<string | null>(null);
  readonly state = signal<PanelState<PagedData<RegimeRecord>>>(LOADING);
  readonly consumers = signal<RegimeConsumer[]>([]);
  /** The filters the rows on screen were read with. */
  private readonly applied = signal({ symbol: '', timeframe: '' });

  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size())));
  readonly singleMarket = computed(() => !!this.applied().symbol && !!this.applied().timeframe);
  readonly bands = computed(() => recordBands(this.rows(), this.theme?.theme() === 'dark'));
  readonly emptyText = computed(() =>
    emptyWords(
      this.store?.off() ?? null,
      'No consumer used a regime label matching these filters in the window (the default window is the last 7 days).',
    ),
  );

  constructor() {
    inject(MarketActivityService, { optional: true })
      ?.changes('records')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (!this.asOf() && this.page() === 1) this.load(true);
      });
  }

  knownConsumer(k: string): boolean {
    return this.consumers().some((c) => c.key === k);
  }

  ngOnInit(): void {
    this.store?.ensure();
    const q = this.route?.snapshot.queryParamMap;
    const get = (k: string) => q?.get(k) ?? '';
    this.f = {
      symbol: get('symbol'),
      timeframe: get('timeframe'),
      consumer: get('consumer'),
      strategyId: get('strategyId'),
      modelId: get('modelId'),
      classifierVersion: get('classifierVersion'),
      regime: (MARKET_REGIMES as readonly string[]).includes(get('regime')) ? get('regime') : '',
      tradingAccountId: get('tradingAccountId'),
      tradeSignalId: get('tradeSignalId'),
      classificationKey: get('classificationKey'),
      from: get('from') ? new Date(get('from')).toISOString().slice(0, 16) : '',
      to: get('to') ? new Date(get('to')).toISOString().slice(0, 16) : '',
    };
    const a = asOfIso(get('asOf'));
    if (a) this.asOf.set(a);
    const p = Number(get('page'));
    if (Number.isInteger(p) && p > 0) this.page.set(p);
    const s = Number(get('size'));
    if ((SIZES as readonly number[]).includes(s)) this.size.set(s);
    this.api.consumers().subscribe({
      next: (r) => this.consumers.set(r?.status && r.data ? r.data : []),
      error: () => this.consumers.set([]),
    });
    this.load();
  }

  apply(): void {
    this.page.set(1);
    if (this.load()) this.writeUrl();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
    this.writeUrl();
  }

  setSize(s: number): void {
    this.size.set(s);
    this.page.set(1);
    this.load();
    this.writeUrl();
  }

  setAsOf(a: string | null): void {
    this.asOf.set(a);
    this.page.set(1);
    this.load();
    this.writeUrl();
  }

  private writeUrl(): void {
    const f = this.f;
    void this.router.navigate([], {
      relativeTo: this.route ?? undefined,
      replaceUrl: true,
      queryParams: {
        symbol: f.symbol.trim().toUpperCase() || null,
        timeframe: f.timeframe || null,
        consumer: f.consumer || null,
        strategyId: f.strategyId.trim() || null,
        modelId: f.modelId.trim() || null,
        classifierVersion: f.classifierVersion.trim() || null,
        regime: f.regime || null,
        tradingAccountId: f.tradingAccountId.trim() || null,
        tradeSignalId: f.tradeSignalId.trim() || null,
        classificationKey: f.classificationKey.trim() || null,
        from: asOfIso(f.from),
        to: asOfIso(f.to),
        asOf: this.asOf(),
        page: this.page() > 1 ? this.page() : null,
        size: this.size() !== 50 ? this.size() : null,
      },
    });
  }

  /** Reads the page; false when a filter is malformed (said beside the filters, nothing sent). */
  load(quiet = false): boolean {
    const f = this.f;
    const sid = f.strategyId.trim();
    const mid = f.modelId.trim();
    const acct = f.tradingAccountId.trim();
    const sig = f.tradeSignalId.trim();
    if (
      (sid && positiveId(sid) === null) ||
      (mid && positiveId(mid) === null) ||
      (acct && positiveId(acct) === null) ||
      (sig && positiveId(sig) === null)
    ) {
      this.problem.set('Strategy, model, account and signal ids are positive whole numbers.');
      return false;
    }
    if ((f.from && !asOfIso(f.from)) || (f.to && !asOfIso(f.to))) {
      this.problem.set('The window is not a valid date and time.');
      return false;
    }
    this.problem.set(null);
    const symbol = f.symbol.trim().toUpperCase();
    this.applied.set({ symbol, timeframe: f.timeframe });
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.api
      .records({
        symbol: symbol || null,
        timeframe: f.timeframe || null,
        consumer: f.consumer || null,
        strategyId: sid ? positiveId(sid) : null,
        modelId: mid ? positiveId(mid) : null,
        classifierVersion: f.classifierVersion.trim() || null,
        regime: f.regime || null,
        tradingAccountId: acct ? positiveId(acct) : null,
        tradeSignalId: sig ? positiveId(sig) : null,
        classificationKey: f.classificationKey.trim() || null,
        from: asOfIso(f.from),
        to: asOfIso(f.to),
        asOf: this.asOf(),
        currentPage: this.page(),
        itemCountPerPage: this.size(),
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The engine refused the records.', (d) => !d?.data?.length);
          if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.state().data) return;
          this.state.set(s);
        },
        error: (e) => {
          if (quiet && this.state().data) return;
          this.state.set(failureState(e, 'Could not load the records.'));
        },
      });
    return true;
  }
}
