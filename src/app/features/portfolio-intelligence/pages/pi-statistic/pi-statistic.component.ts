import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  num,
  ratioPct,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import { IDLE, LOADING, type PanelState } from '@features/research-studio/model/panel-state';

import { PiStateComponent, type PiStateLike } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  canCompareStatistics,
  clockLabel,
  positiveId,
  statisticAvailability,
  utc,
} from '../../model/pi-logic';
import { piAccountRoute, piRoute } from '../../model/pi-routes';
import { PiApiService } from '../../services/pi-api.service';
import type { PortfolioStatisticDto } from '../../types/pi.types';

/** What each missing-data treatment means for the value (the engine's enum names). */
const MISSING_MEANING: Record<string, string> = {
  Excluded: 'missing periods leave the denominator',
  ZeroFilled: 'missing periods count as zero',
  CarriedForward: 'the last observed value is carried forward',
  Refused: 'no value while a period is missing',
};

/** The availability segments, in reading order, each with its own tone (observed first; the four kinds of missing). */
const SEGMENTS: {
  key: 'observed' | 'feedUnavailable' | 'strategyDisabled' | 'notYetExisting' | 'beforeCapture';
  label: string;
  tone: string;
}[] = [
  { key: 'observed', label: 'Observed', tone: 'var(--rk-tone-ok)' },
  { key: 'feedUnavailable', label: 'Feed unavailable', tone: 'var(--rk-tone-bad)' },
  { key: 'strategyDisabled', label: 'Strategy disabled', tone: 'var(--rk-tone-warn)' },
  { key: 'notYetExisting', label: 'Did not exist yet', tone: 'var(--rk-tone-neutral)' },
  { key: 'beforeCapture', label: 'Before capture', tone: 'var(--rk-tone-external)' },
];

/**
 * One statistic with its provenance (FR-P03), value first: the figure with its units and currency, the clock it is
 * aggregated on and its window; then population, denominator (and its count), missing-data treatment, the account /
 * comparison it belongs to, and the availability of its periods as one bar — a genuine zero is "observed", never
 * confused with an unavailable feed, a disabled strategy, a strategy that did not exist yet or a period before capture.
 * "Compare with" applies the engine's rule (`StatisticProvenance.CanCompare`): a refused comparison shows every mismatch,
 * and no side-by-side value is offered. The picker offers the engine's list of statistics of the same comparison (or,
 * without one, the same account) — `GET statistics/list`, newest first — so nobody types an id.
 */
/** How many statistics of the same comparison / account the compare picker offers (newest first). */
export const STAT_PICK_COUNT = 50;

@Component({
  selector: 'app-pi-statistic',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      :host {
        display: block;
      }
      .stack-bar {
        display: flex;
        height: 12px;
        border-radius: 4px;
        overflow: hidden;
        background: var(--rk-surface-sunken);
        margin: 4px 0 8px;
      }
      .stack-bar > span {
        display: block;
        height: 100%;
        min-width: 2px;
      }
      .stack-bar > span + span {
        border-left: 1px solid var(--rk-surface);
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 14px;
        list-style: none;
        margin: 0 0 8px;
        padding: 0;
        font-size: 12.5px;
      }
      .legend i {
        display: inline-block;
        width: 9px;
        height: 9px;
        border-radius: 3px;
        margin-right: 5px;
      }
      .legend strong {
        font-variant-numeric: tabular-nums;
      }
      .cmp-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 8px;
        align-items: flex-end;
      }
    `,
  ],
  template: `
    @if (id === null) {
      <app-pi-state [state]="invalidState" data-testid="pi-stat-invalid">
        <a routerLink="/portfolio-intelligence">Back to the accounts</a>
      </app-pi-state>
    } @else if (stat(); as s) {
      <rk-page-shell
        [title]="s.name"
        [eyebrow]="'Statistic #' + s.id + ' · ' + clockText()"
        [trail]="trail()"
        [kpis]="kpis()"
        kpiLabel="The statistic"
        [asOf]="s.computedAtUtc"
        [source]="
          'engine statistic #' +
          s.id +
          (s.computationId ? ' · computation #' + s.computationId : '')
        "
        lede="A number with its provenance: what it counts, over which periods and on which clock — so it is only ever compared with a statistic made the same way."
        testId="pi-stat-page"
        titleTestId="pi-stat-name"
      >
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>

        <div class="pi-stack">
          <rk-section title="Provenance" [level]="3" hint="How the value is defined.">
            <div data-testid="pi-stat-provenance">
              <rk-fact-grid [facts]="facts()" [columns]="3" />
            </div>
          </rk-section>

          <rk-section
            title="Periods by availability"
            [level]="3"
            [hint]="
              avail().counts
                ? 'Every period of the window, observed or missing with its reason. A genuine zero is observed.'
                : null
            "
          >
            @if (avail().counts; as c) {
              <div class="stack-bar" role="img" [attr.aria-label]="barText()">
                @for (g of segments; track g.key) {
                  @if (c[g.key] > 0) {
                    <span
                      [style.width.%]="(c[g.key] / (c.total || 1)) * 100"
                      [style.background]="g.tone"
                      [attr.title]="g.label + ': ' + c[g.key]"
                    ></span>
                  }
                }
              </div>
              <ul class="legend">
                @for (g of segments; track g.key) {
                  <li>
                    <i [style.background]="g.tone" aria-hidden="true"></i>{{ g.label }}
                    <strong>{{ c[g.key] }}</strong>
                  </li>
                }
              </ul>
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Availability table">
                <table class="rk-table" data-testid="pi-stat-availability">
                  <thead>
                    <tr>
                      <th scope="col" class="num">Observed</th>
                      <th scope="col" class="num">of which genuine zero</th>
                      <th scope="col" class="num">Feed unavailable</th>
                      <th scope="col" class="num">Strategy disabled</th>
                      <th scope="col" class="num">Did not exist yet</th>
                      <th scope="col" class="num">Before capture</th>
                      <th scope="col" class="num">Missing / total (periods)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td class="num">{{ c.observed }}</td>
                      <td class="num">{{ c.genuineZero }}</td>
                      <td class="num">{{ c.feedUnavailable }}</td>
                      <td class="num">{{ c.strategyDisabled }}</td>
                      <td class="num">{{ c.notYetExisting }}</td>
                      <td class="num">{{ c.beforeCapture }}</td>
                      <td class="num">{{ c.missing }} / {{ c.total }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="muted small"
                >The engine stored no period availability for this statistic.</p
              >
            }
          </rk-section>

          <rk-section
            title="Compare with another statistic"
            [level]="3"
            hint="Comparable only on the same clock, population, units, currency, denominator, missing-data treatment and window — otherwise refused with every mismatch named."
          >
            <form class="cmp-row pi-toolbar" (submit)="$event.preventDefault(); compare()">
              @if (recent().length) {
                <label>
                  {{
                    s.comparisonId
                      ? 'A statistic of comparison #' + s.comparisonId
                      : 'A statistic of account #' + s.tradingAccountId
                  }}
                  <select
                    class="input"
                    name="recent"
                    [ngModel]="otherId()"
                    (ngModelChange)="otherId.set($event ?? '')"
                    data-testid="pi-stat-recent-pick"
                  >
                    <option value="">Choose…</option>
                    @for (r of recent(); track r.id) {
                      <option [value]="'' + r.id"
                        >#{{ r.id }} {{ r.name }} · computed {{ utc(r.computedAtUtc) }}</option
                      >
                    }
                  </select>
                </label>
              }
              <label>
                or its id
                <input
                  class="input"
                  name="other"
                  inputmode="numeric"
                  [ngModel]="otherId()"
                  (ngModelChange)="otherId.set($event ?? '')"
                  data-testid="pi-stat-other"
                />
              </label>
              <button
                type="submit"
                class="btn btn-sm"
                [disabled]="!otherValid()"
                data-testid="pi-stat-compare"
              >
                Compare
              </button>
            </form>
            <app-pi-state [state]="other()" [compact]="true" (retry)="compare()" />
            @if (verdict(); as v) {
              @if (v.allowed) {
                <p class="notice notice--ok" role="status" data-testid="pi-stat-verdict">
                  Comparable: {{ s.name }} = {{ valueText(s) }} vs
                  <a [routerLink]="statRoute(otherStat()!.id)">{{ otherStat()!.name }}</a> =
                  {{ valueText(otherStat()!) }}.
                </p>
              } @else {
                <div class="notice notice--bad" role="alert" data-testid="pi-stat-refusal">
                  <div>
                    <strong>{{ v.refusalReason }}</strong>
                    <ul class="small">
                      @for (m of v.mismatches; track $index) {
                        <li>{{ m }}</li>
                      }
                    </ul>
                  </div>
                </div>
              }
            }
          </rk-section>
        </div>
      </rk-page-shell>
    } @else {
      <rk-section [title]="'Statistic #' + id" [level]="2">
        <app-refresh-button rkToolbar [refreshing]="loading()" (refresh)="load()" />
        <app-pi-state
          [state]="state()"
          shape="kpis"
          [count]="4"
          loadingLabel="Loading the statistic…"
          unavailableTestId="pi-stat-unavailable"
          (retry)="load()"
        >
          <a routerLink="/portfolio-intelligence">Back to the accounts</a>
        </app-pi-state>
      </rk-section>
    }
  `,
})
export class PiStatisticPageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly route = inject(ActivatedRoute);

  readonly utc = utc;
  readonly clockLabel = clockLabel;
  readonly segments = SEGMENTS;
  readonly statRoute = piRoute.statistic;
  raw = '';
  id: number | null = null;
  invalidState: PiStateLike = { status: 'notFound', message: null };

  readonly state = signal<PiState<PortfolioStatisticDto>>(LOADING);
  readonly loading = signal(false);
  readonly other = signal<PanelState<PortfolioStatisticDto> | PiState<PortfolioStatisticDto>>(IDLE);
  readonly otherId = signal('');
  /** The engine's statistics of the same comparison (else account), newest first, without this one. */
  readonly recent = signal<PortfolioStatisticDto[]>([]);
  readonly otherValid = computed(() => positiveId(String(this.otherId()).trim()) !== null);
  readonly stat = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly otherStat = computed(() =>
    this.other().status === 'ready' ? (this.other().data as PortfolioStatisticDto) : null,
  );
  readonly avail = computed(() => {
    const s = this.stat();
    return s ? statisticAvailability(s) : { counts: null, refusal: null };
  });
  readonly verdict = computed(() => {
    const a = this.stat();
    const b = this.otherStat();
    return a && b ? canCompareStatistics(a, b) : null;
  });
  readonly clockText = computed(() => {
    const s = this.stat();
    return s ? clockLabel(s.clock, s.clockDescription) : '';
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const s = this.stat();
    const t: RkCrumb[] = [{ label: 'Portfolio Intelligence', route: '/portfolio-intelligence' }];
    if (s?.tradingAccountId)
      t.push({
        kind: 'Account',
        label: `#${s.tradingAccountId}`,
        route: piAccountRoute(s.tradingAccountId) ?? undefined,
      });
    if (s?.comparisonId)
      t.push({
        kind: 'Comparison',
        label: `#${s.comparisonId}`,
        route: piRoute.comparison(s.comparisonId) ?? undefined,
      });
    t.push({ kind: 'Statistic', label: `#${this.id}` });
    return t;
  });

  /** The headline: the value with its units and currency, then the denominator and the window. */
  readonly kpis = computed<RkKpi[]>(() => {
    const s = this.stat();
    if (!s) return [];
    const c = this.avail().counts;
    return [
      {
        label: 'Value',
        value: s.value === null ? null : num(s.value),
        unit: this.unitText(s),
        caption:
          s.value === null
            ? `no value${this.avail().refusal ? ' — ' + this.avail().refusal : ''}`
            : `on ${this.clockText()}`,
        tone: s.value === null ? 'warn' : 'accent',
        testId: 'pi-stat-value',
      },
      {
        label: 'Denominator',
        value: num(s.denominatorCount),
        unit: s.denominator,
        caption: 'n — what the value is divided over',
      },
      {
        label: 'Periods observed',
        value: c ? `${c.observed} of ${c.total}` : null,
        caption: c
          ? `${ratioPct(c.observed, c.total)} observed · ${c.missing ?? 0} missing`
          : 'availability not stored',
        tone: c && (c.missing ?? 0) > 0 ? 'warn' : undefined,
      },
      {
        label: 'Window',
        value: s.windowFromUtc ? utcStamp(s.windowFromUtc, false) : null,
        caption: s.windowFromUtc
          ? `→ ${utcStamp(s.windowToUtc, false)} (UTC)`
          : 'no window declared',
      },
    ];
  });

  readonly facts = computed<RkFact[]>(() => {
    const s = this.stat();
    if (!s) return [];
    return [
      { label: 'Population', value: s.population, wide: true },
      {
        label: 'Denominator',
        value: `${s.denominator} (n = ${s.denominatorCount})`,
        testId: 'pi-stat-denominator',
      },
      { label: 'Units', value: this.unitText(s) },
      { label: 'Clock', value: this.clockText(), testId: 'pi-stat-clock', wide: true },
      {
        label: 'Missing data',
        value: s.missingTreatment,
        aside: MISSING_MEANING[s.missingTreatment] ?? undefined,
        testId: 'pi-stat-missing',
      },
      {
        label: 'Window (UTC)',
        value: s.windowFromUtc ? `${utc(s.windowFromUtc)} → ${utc(s.windowToUtc)}` : null,
        empty: 'no window declared',
        wide: true,
      },
      {
        label: 'Account',
        value: s.tradingAccountId ? `Account #${s.tradingAccountId}` : null,
        route: piAccountRoute(s.tradingAccountId) ?? undefined,
        empty: 'none',
      },
      {
        label: 'Comparison',
        value: s.comparisonId ? `Comparison #${s.comparisonId}` : null,
        route: piRoute.comparison(s.comparisonId) ?? undefined,
        empty: 'none',
      },
      {
        label: 'Objective version',
        value: `v${s.objectiveVersion}`,
        route: piAccountRoute(s.tradingAccountId, 'objective') ?? undefined,
      },
      {
        label: 'Computed',
        value: utc(s.computedAtUtc),
        aside: s.computationId ? `computation #${s.computationId}` : undefined,
      },
    ];
  });

  readonly barText = computed(() => {
    const c = this.avail().counts;
    if (!c) return '';
    return SEGMENTS.map((g) => `${g.label} ${c[g.key]}`).join(', ') + ` of ${c.total ?? 0} periods`;
  });

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    if (this.id === null) {
      this.invalidState = { status: 'notFound', message: `“${this.raw}” is not a statistic id.` };
      return;
    }
    this.load();
  }

  /** "account currency · USD" → "USD (account currency)"; units and currency both shown once. */
  unitText(s: Pick<PortfolioStatisticDto, 'units' | 'currency'>): string {
    if (!s.currency) return s.units;
    return s.units && s.units !== s.currency ? `${s.currency} (${s.units})` : s.currency;
  }

  valueText(s: PortfolioStatisticDto): string {
    return s.value === null ? 'no value' : `${num(s.value)} ${this.unitText(s)}`;
  }

  load(): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (this.state().status !== 'ready') this.state.set(LOADING);
    this.api.statistic(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const st = piEnvelope(r, 'The engine refused the statistic.');
        this.state.set(st);
        if (st.status === 'ready' && st.data) this.loadCandidates(st.data);
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the statistic.'));
      },
    });
  }

  /** The compare picker's list: the same comparison's statistics, else the same account's (`GET statistics/list`). */
  private loadCandidates(d: PortfolioStatisticDto): void {
    const q = d.comparisonId
      ? { comparisonId: d.comparisonId }
      : d.tradingAccountId
        ? { accountId: d.tradingAccountId }
        : null;
    if (!q) {
      this.recent.set([]);
      return;
    }
    this.api.statistics({ ...q, currentPage: 1, itemCountPerPage: STAT_PICK_COUNT }).subscribe({
      next: (r) =>
        this.recent.set(r?.status ? (r.data?.data ?? []).filter((x) => x.id !== this.id) : []),
      // The picker is a convenience: without it the id box still works.
      error: () => this.recent.set([]),
    });
  }

  compare(): void {
    const id = positiveId(String(this.otherId()).trim());
    if (id === null) return;
    this.other.set(LOADING);
    this.api.statistic(id).subscribe({
      next: (r) => this.other.set(piEnvelope(r, 'The engine refused the statistic.')),
      error: (e) => this.other.set(piFailure(e, 'Could not load the statistic.')),
    });
  }
}
