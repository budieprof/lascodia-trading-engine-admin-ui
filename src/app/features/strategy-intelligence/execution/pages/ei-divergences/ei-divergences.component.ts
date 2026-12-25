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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  utcStamp,
  type RkState,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import {
  EiAsOfComponent,
  EiSegmentedComponent,
  EiVenueControlComponent,
} from '../../components/ei-controls/ei-controls.component';
import {
  CLASS_LABEL,
  EXECUTION_AREA,
  evidenceOf,
  pctText,
  routeAbsence,
} from '../../model/execution-logic';
import {
  classState,
  divergencePerFill,
  eiStatus,
  keepOnQuietFailure,
  meterPct,
  unitNumber,
  unitWord,
  venueOf,
  venueState,
  type EiVenue,
  type InUnit,
} from '../../model/execution-view';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import { ExecutionPrefsService } from '../../services/execution-prefs.service';
import {
  DIVERGENCE_CLASSES,
  type ExecutionDivergence,
  type ExecutionDivergenceTotals,
  type PagedWithTotals,
} from '../../types/execution.types';

const localInput = (iso: string | null): string => {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 16);
};

interface RouteCell {
  /** Linked to its route; `hidden` = withheld (or missing: the engine answers the same); `none` = not routed. */
  kind: 'linked' | 'hidden' | 'none';
  state: RkState;
  routeId: number | null;
}

interface DivergenceRow {
  d: ExecutionDivergence;
  realised: InUnit;
  assumed: InUnit;
  excessFill: number;
  barTick: number | null;
  barText: string;
  route: RouteCell;
}

/**
 * Divergence analyses (`GET divergences/list`, smx.read): per strategy, symbol and venue, realised against assumed cost
 * per fill (in the area's unit) over the window, the class, material / persistent, the excess against THAT row's bar
 * (a mini bullet; "not recorded" when the row predates the bars), the evidence counts and the route to research
 * (`routeState` → linked / hidden from you / none). `latestOnly` keeps the newest per strategy / symbol / venue. The
 * Paper | Live | Both control is the engine's `venue` filter, and the class chips and the summary line are the engine's
 * `totals` over every row the filters select (UX gaps 2026-12-23) — never a count over the page shown. URL:
 * `?strategyId&symbol&class&latestOnly&venue&asOf&page`.
 */
@Component({
  selector: 'app-ei-divergences',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    EiAsOfComponent,
    EiSegmentedComponent,
    EiVenueControlComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
    '../../styles/ei.scss',
  ],
  styles: [
    `
      .filter-block {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 14px;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
      }
      .st-pad {
        padding: 0 14px;
      }
      .st-pad:empty {
        display: none;
      }
      .glyph {
        font-size: 12px;
      }
    `,
  ],
  template: `
    <rk-section
      title="Divergences"
      [level]="2"
      [count]="state().data ? total() : null"
      countNoun="analyses"
      hint="Which strategy × symbol × venue departs from its cost assumption, why (the class), and whether it went to research. Newest first; a new row is stored only when the result changed."
      [flush]="true"
    >
      <ng-container rkToolbar>
        <ei-venue-control
          label="Venue"
          [value]="venue"
          testId="ei-dv-venue"
          (changed)="setVenue($event)"
        />
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>
      <div class="filter-block">
        <form class="ei-filters" (ngSubmit)="apply()" aria-label="Filter divergences">
          <label>
            Strategy id
            <input
              class="input id"
              name="strategy"
              inputmode="numeric"
              [(ngModel)]="strategy"
              data-testid="ei-dv-strategy"
            />
          </label>
          <label>
            Symbol
            <input
              class="input id"
              name="symbol"
              maxlength="20"
              [(ngModel)]="symbol"
              data-testid="ei-dv-symbol"
            />
          </label>
          <label class="check">
            <input
              type="checkbox"
              name="latest"
              [(ngModel)]="latestOnly"
              data-testid="ei-dv-latest"
            />
            Newest per strategy / symbol / venue only
          </label>
          <label>
            As of (UTC)
            <input class="input" type="datetime-local" name="asOf" [(ngModel)]="asOf" />
          </label>
          <button type="submit" class="btn btn-sm">Apply</button>
        </form>
        <ei-segmented
          label="Class"
          [options]="classOptions()"
          [value]="classification"
          testId="ei-dv-class"
          (changed)="setClass($event)"
        />
        @if (problem()) {
          <p class="problem" role="alert">{{ problem() }}</p>
        }
        <ei-as-of [asOf]="appliedAsOf()" (back)="backToNow()" />
        @if (totals(); as t) {
          <p class="hint" data-testid="ei-dv-totals">
            {{ num(t.total) }} {{ t.total === 1 ? 'analysis' : 'analyses' }} match ·
            {{ num(t.material) }} material · {{ num(t.persistent) }} persistent (counted by the
            engine over every page)
          </p>
        }
      </div>
      @if (state().status === 'loading' && !state().data) {
        <rk-skeleton shape="table" [count]="6" label="Loading the divergence analyses…" />
      }
      <div class="st-pad">
        <rk-state
          [status]="st()"
          [message]="state().message"
          emptyText="No divergence analysis matches. The pass stores one per strategy, symbol and venue when the result changes."
          permission="smx.read"
          (retry)="load()"
        />
        @if (stale()) {
          <p class="stale" role="status"
            >Could not refresh — showing the last answer. {{ stale() }}</p
          >
        }
      </div>
      @if (rows().length) {
        <div class="rk-table-wrap tall" tabindex="0" role="region" aria-label="Divergences table">
          <table class="rk-table" data-testid="ei-dv-table">
            <caption class="sr-only">Divergence analyses, newest first</caption>
            <thead>
              <tr>
                <th scope="col">Analysis</th>
                <th scope="col">Strategy</th>
                <th scope="col">Symbol</th>
                <th scope="col">Venue</th>
                <th scope="col">Class</th>
                <th scope="col">Material</th>
                <th scope="col">Persistent</th>
                <th scope="col" class="num">Excess (% vs its bar)</th>
                <th scope="col" class="num">Realised ({{ unitName() }} / fill)</th>
                <th scope="col" class="num">Assumed ({{ unitName() }} / fill)</th>
                <th scope="col">Dominant</th>
                <th scope="col" class="num">Comparable fills</th>
                <th scope="col" class="num">Sessions</th>
                <th scope="col">Window (UTC)</th>
                <th scope="col">Route</th>
                <th scope="col">Known (UTC)</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.d.id) {
                <tr [attr.data-testid]="'ei-dv-row-' + r.d.id">
                  <td>
                    <a
                      class="link"
                      [routerLink]="[area, 'divergences', r.d.id]"
                      [attr.data-testid]="'ei-dv-link-' + r.d.id"
                      >Divergence #{{ r.d.id }}</a
                    >
                  </td>
                  <td
                    ><a class="link" [routerLink]="['/strategies', r.d.strategyId]"
                      >Strategy #{{ r.d.strategyId }}</a
                    ></td
                  >
                  <td>{{ r.d.symbol }}</td>
                  <td><rk-chip size="sm" [state]="venue$(r.d.isPaperAccount)" /></td>
                  <td><rk-chip size="sm" [state]="cls(r.d.classification)" /></td>
                  <td>
                    <span class="glyph" aria-hidden="true">{{ r.d.material ? '●' : '○' }}</span>
                    {{ r.d.material ? 'yes' : 'no' }}
                  </td>
                  <td>
                    <span class="glyph" aria-hidden="true">{{ r.d.persistent ? '●' : '○' }}</span>
                    {{ r.d.persistent ? 'yes' : 'no' }}
                  </td>
                  <td class="num" [attr.title]="r.barText">
                    {{ pct(r.d.excessRatio) }}
                    <span class="bullet" aria-hidden="true">
                      <span class="fill" [style.width.%]="r.excessFill"></span>
                      @if (r.barTick !== null) {
                        <span class="tick" [style.left.%]="r.barTick"></span>
                      }
                    </span>
                    <span class="sub">{{ r.barText }}</span>
                  </td>
                  <td class="num"
                    >{{ unitNumber(r.realised.value, r.realised.unit)
                    }}{{ r.realised.fellBack ? ' (price units)' : '' }}</td
                  >
                  <td class="num"
                    >{{ unitNumber(r.assumed.value, r.assumed.unit)
                    }}{{ r.assumed.fellBack ? ' (price units)' : '' }}</td
                  >
                  <td>{{ r.d.dominantComponent ?? '—' }}</td>
                  <td class="num">{{ num(r.d.fills) }}</td>
                  <td class="num">{{ num(r.d.sessions) }}</td>
                  <td
                    >{{ stamp(r.d.windowFromUtc, false) }} – {{ stamp(r.d.windowToUtc, false) }}</td
                  >
                  <td [attr.data-testid]="'ei-dv-route-' + r.d.id">
                    @if (r.route.kind === 'linked' && r.route.routeId) {
                      <a
                        class="link"
                        [routerLink]="[area, 'routes']"
                        [queryParams]="{ id: r.route.routeId, strategyId: r.d.strategyId }"
                        >Linked · route #{{ r.route.routeId }}</a
                      >
                    } @else {
                      <rk-chip size="sm" [state]="r.route.state" />
                    }
                  </td>
                  <td>{{ stamp(r.d.knownAtUtc) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="pager" role="navigation" aria-label="Pages of divergence analyses">
          <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)"
            >Previous</button
          >
          <span>Page {{ page() }} of {{ pages() }} · {{ num(total()) }} analyses</span>
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() >= pages()"
            (click)="go(page() + 1)"
            >Next</button
          >
        </div>
      }
    </rk-section>
  `,
})
export class EiDivergencesPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly prefs = inject(ExecutionPrefsService);
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = EXECUTION_AREA;
  readonly cls = classState;
  readonly venue$ = venueState;
  readonly pct = pctText;
  readonly num = num;
  readonly unitNumber = unitNumber;
  readonly size = 50;
  /** The class chips, each with the engine's count over every other filter (`totals.byClassification`). */
  readonly classOptions = computed(() => {
    const by = this.totals()?.byClassification ?? null;
    const n = (c: string) => (by && typeof by[c] === 'number' ? ` · ${num(by[c])}` : '');
    const any = by ? ` · ${num(Object.values(by).reduce((a, b) => a + b, 0))}` : '';
    return [
      { value: '', label: 'Any' + any },
      ...DIVERGENCE_CLASSES.map((c) => ({ value: c, label: (CLASS_LABEL[c] ?? c) + n(c) })),
    ];
  });
  strategy = '';
  symbol = '';
  classification = '';
  latestOnly = true;
  asOf = '';
  venue: EiVenue = 'both';
  readonly page = signal(1);
  readonly appliedAsOf = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly stale = signal<string | null>(null);
  readonly state =
    signal<PanelState<PagedWithTotals<ExecutionDivergence, ExecutionDivergenceTotals>>>(LOADING);
  readonly totals = computed(() => this.state().data?.totals ?? null);
  readonly st = computed(() => {
    const s = this.state();
    return s.status === 'loading' && !s.data ? null : eiStatus(s);
  });
  readonly unitName = computed(() => unitWord(this.prefs.units()));

  readonly rows = computed<DivergenceRow[]>(() => {
    const u = this.prefs.units();
    return (this.state().data?.data ?? []).map((d) => {
      const bar = evidenceOf(d).thresholds?.excess ?? null;
      const max = Math.max(1, d.excessRatio ?? 0, bar?.value ?? 0);
      return {
        d,
        realised: divergencePerFill(d, 'realised', u),
        assumed: divergencePerFill(d, 'assumed', u),
        excessFill: meterPct(d.excessRatio, max),
        barTick: bar ? meterPct(bar.value, max) : null,
        barText: bar ? `bar > ${pctText(bar.value, 0)}` : 'bar not recorded',
        route: this.routeCell(d),
      };
    });
  });
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size)));

  /** The route as the engine states it (`routeState`), else the older engine's inference (`routeAbsence`). */
  routeCell(d: ExecutionDivergence): RouteCell {
    if (d.routeId)
      return { kind: 'linked', state: { tone: 'info', label: 'Linked' }, routeId: d.routeId };
    const a = routeAbsence(d);
    if (a?.kind === 'hidden')
      return {
        kind: 'hidden',
        state: {
          tone: 'hidden',
          label:
            d.routeState === 'withheld' ? 'hidden from you' : 'hidden from you or does not exist',
          hint: a.text,
        },
        routeId: null,
      };
    return {
      kind: 'none',
      state: { tone: 'neutral', label: 'not routed', hint: a?.text },
      routeId: null,
    };
  }

  stamp(iso: string | null | undefined, withTime = true): string {
    return iso ? utcStamp(iso, withTime) : 'unknown';
  }

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('strategyId') ?? '';
    this.symbol = q?.get('symbol') ?? '';
    const cls = q?.get('class') ?? '';
    this.classification = (DIVERGENCE_CLASSES as readonly string[]).includes(cls) ? cls : '';
    this.latestOnly = q?.get('latestOnly') !== 'false';
    this.venue = venueOf(q?.get('venue'));
    this.asOf = localInput(q?.get('asOf') ?? null);
    const p = positiveId(q?.get('page') ?? '');
    if (p) this.page.set(p);
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('divergences')
        .subscribe(() => !this.loading() && !this.appliedAsOf() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  setVenue(v: EiVenue): void {
    this.venue = v;
    this.apply();
  }

  setClass(c: string): void {
    this.classification = c;
    this.apply();
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  backToNow(): void {
    this.asOf = '';
    this.apply();
  }

  load(quiet = false): void {
    const strategyId = positiveId(this.strategy.trim());
    if (this.strategy.trim() && strategyId === null) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    const asOf = asOfIso(this.asOf);
    this.appliedAsOf.set(asOf);
    if (!quiet) this.writeUrl(strategyId, asOf);
    this.loading.set(true);
    const prev = this.state();
    if (!quiet || prev.status !== 'ready') this.state.set(LOADING);
    const settle = (
      next: PanelState<PagedWithTotals<ExecutionDivergence, ExecutionDivergenceTotals>>,
    ) => {
      this.loading.set(false);
      const k = keepOnQuietFailure(prev, next, quiet);
      this.state.set(k.state);
      this.stale.set(k.stale);
    };
    this.api
      .divergences({
        strategyId,
        symbol: this.symbol.trim() || null,
        classification: this.classification || null,
        latestOnly: this.latestOnly ? true : null,
        venue: this.venue === 'both' ? null : this.venue,
        asOf,
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) =>
          settle(envelopeState(r, 'The engine refused the divergences.', (d) => !d?.data?.length)),
        error: (e) => settle(failureState(e, 'Could not load the divergences.')),
      });
  }

  private writeUrl(strategyId: number | null, asOf: string | null): void {
    void this.router
      .navigate([], {
        replaceUrl: true,
        queryParams: {
          strategyId,
          symbol: this.symbol.trim() || null,
          class: this.classification || null,
          latestOnly: this.latestOnly ? null : false,
          venue: this.venue === 'both' ? null : this.venue,
          asOf,
          page: this.page() > 1 ? this.page() : null,
        },
      })
      .catch(() => undefined);
  }
}
