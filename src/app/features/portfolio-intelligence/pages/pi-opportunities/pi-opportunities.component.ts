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
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  RkChipComponent,
  RkKpiStripComponent,
  RkSectionComponent,
  num,
  ratioPct,
  spaced,
  type RkKpi,
  type RkTone,
} from '@shared/components/research-kit';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { tradingRoute } from '../../model/pi-routes';
import { queryText, writeQuery } from '../../model/pi-url';
import {
  EMPTY_FILTER,
  STAGE_TONE,
  availabilityLabel,
  dateInputToIso,
  filterOpportunities,
  lots,
  pageOf,
  reasonText,
  stageCounts,
  utc,
  utcDate,
  type OpportunityFilter,
} from '../../model/pi-logic';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiApiService } from '../../services/pi-api.service';
import {
  OPPORTUNITY_STAGES,
  type AccountOpportunitiesDto,
  type OpportunityRecordView,
  type OpportunityStage,
} from '../../types/pi.types';

const PAGE_SIZE = 50;
const LIMITS = [500, 1000, 2500, 5000];
const PRESETS = [7, 30, 90];
const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ORIGINS = ['Captured', 'Expanded', 'Derived'];
const SITES = [
  'SignalValidator',
  'RiskPipeline',
  'Allocation',
  'RejectionReporter',
  'ExecutionReport',
  'PaperRouter',
  'PortfolioBacktest',
  'StreamWorker',
];

/**
 * The opportunity stream explorer (plan §5.3): the ordered pre-filter decisions of the account — Eligible, Rejected
 * (with the rule), Blocked (with the binding constraint), Submitted, Filled — over a window, with the stream's
 * coverage: history before capture started is UNAVAILABLE, never zero, and every gap is listed with its reason. Stage
 * and window are filtered by the engine (≤ 5000 records, "truncated" said plainly); symbol, strategy, reason, origin and
 * site filter the returned window; 50 a page.
 */
@Component({
  selector: 'app-pi-opportunities',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PiStateComponent,
    RkChipComponent,
    RkKpiStripComponent,
    RkSectionComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .seg {
        display: inline-flex;
        padding: 2px;
        gap: 2px;
        border: 1px solid var(--rk-hairline);
        border-radius: 8px;
        background: var(--rk-surface-sunken);
      }
      .seg .btn {
        min-height: 24px;
        padding: 0 8px;
        border: 0;
        background: transparent;
        font-size: 12px;
      }
      .funnel {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 6px;
        margin: 0;
        font-size: 12.5px;
      }
      .funnel .arrow {
        color: var(--text-tertiary, var(--text-secondary));
      }
      .funnel .side {
        margin-left: 10px;
        color: var(--text-secondary);
      }
      .cov {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
        margin: 0;
        font-size: 12.5px;
      }
      .gaps {
        margin-top: 8px;
      }
      .sub {
        display: block;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .clip {
        max-width: 26rem;
      }
      .ops-wrap {
        max-height: 620px;
      }
    `,
  ],
  template: `
    <rk-section
      title="Opportunity stream"
      [level]="3"
      hint="Every pre-filter decision on this account's signals, in stream order: Eligible, Rejected (with the rule), Blocked (with the binding constraint), Submitted, Filled. History before capture started is unavailable — never zero."
      testId="pi-op-section"
    >
      <form
        rkToolbar
        class="pi-toolbar"
        (submit)="$event.preventDefault(); apply()"
        data-testid="pi-op-server-filters"
        aria-label="Window and stage (filtered by the engine)"
      >
        <label>
          From (UTC)
          <input
            class="input"
            type="date"
            name="from"
            [ngModel]="from()"
            (ngModelChange)="from.set($event ?? '')"
          />
        </label>
        <label>
          To (UTC)
          <input
            class="input"
            type="date"
            name="to"
            [ngModel]="to()"
            (ngModelChange)="to.set($event ?? '')"
          />
        </label>
        <label>
          Stage
          <select
            class="input"
            name="stage"
            [ngModel]="stage()"
            (ngModelChange)="stage.set($event)"
            data-testid="pi-op-stage"
          >
            <option value="">Every stage</option>
            @for (s of stages; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </label>
        <label>
          At most (records)
          <select
            class="input"
            name="limit"
            [ngModel]="limit()"
            (ngModelChange)="limit.set(+$event)"
          >
            @for (l of limits; track l) {
              <option [ngValue]="l">{{ l }}</option>
            }
          </select>
        </label>
        <button type="submit" class="btn btn-sm btn-primary" data-testid="pi-op-apply">Load</button>
        <div class="seg" role="group" aria-label="Quick windows">
          @for (d of presets; track d) {
            <button
              type="button"
              class="btn btn-sm"
              (click)="preset(d)"
              [attr.data-testid]="'pi-op-preset-' + d"
            >
              Last {{ d }} days
            </button>
          }
        </div>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </form>

      <div class="pi-stack">
        <app-pi-state
          [state]="state()"
          shape="table"
          loadingLabel="Loading the opportunity stream…"
          emptyText="No opportunity was recorded for this account in this window — the capture records one for every signal that reaches the account."
          (retry)="load()"
        />

        @if (data(); as d) {
          <rk-kpi-strip
            [kpis]="kpis()"
            label="Stages in the window"
            [asOf]="readAt()"
            [source]="
              'engine opportunity stream · ' +
              d.records.length +
              ' records · counts after the filters below'
            "
          />
          <p class="funnel" data-testid="pi-op-counts" aria-label="Stage counts">
            @for (s of funnel; track s; let last = $last) {
              <rk-chip [tone]="chipTone(s)" [label]="s + ' ' + counts()[s]" size="sm" />
              @if (!last) {
                <span class="arrow" aria-hidden="true">→</span>
              }
            }
            <span class="side">refused:</span>
            @for (s of refusedStages; track s) {
              <rk-chip [tone]="chipTone(s)" [label]="s + ' ' + counts()[s]" size="sm" />
            }
          </p>

          <div data-testid="pi-op-coverage">
            <p class="cov">
              <rk-chip
                [tone]="d.coverage.complete ? 'ok' : 'warn'"
                [label]="d.coverage.complete ? 'Coverage complete' : 'Coverage incomplete'"
              />
              <span>
                Capture first seen:
                {{
                  d.coverage.captureFirstSeenUtc
                    ? utc(d.coverage.captureFirstSeenUtc)
                    : 'never (no captured record yet)'
                }}
              </span>
              <span>· {{ d.coverage.pendingOutboxRows }} staged row(s) not yet recorded.</span>
            </p>
            @if (d.coverage.gaps.length) {
              <details class="gaps" [open]="d.coverage.gaps.length <= 3">
                <summary class="small">
                  ▲ {{ d.coverage.gaps.length }} period(s) without evidence — unavailable, never
                  zero
                </summary>
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Coverage gaps table"
                >
                  <table class="rk-table" data-testid="pi-op-gaps">
                    <caption class="sr-only">Periods without evidence · UTC</caption>
                    <thead>
                      <tr>
                        <th scope="col">Kind</th>
                        <th scope="col">From (UTC)</th>
                        <th scope="col">To (UTC)</th>
                        <th scope="col">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (g of d.coverage.gaps; track $index) {
                        <tr>
                          <td
                            ><strong>{{ availability(g.kind) }}</strong></td
                          >
                          <td>{{ utc(g.fromUtc) }}</td>
                          <td>{{ utc(g.toUtc) }}</td>
                          <td>{{ g.reason }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </details>
            }
          </div>

          @if (d.truncated) {
            <p class="notice notice--warn" role="status" data-testid="pi-op-truncated">
              The engine returned the first {{ d.records.length }} records of the window only (limit
              {{ limit() }}). Narrow the window or the stage, or raise the limit, to see the rest.
            </p>
          }

          <form
            class="pi-toolbar"
            (submit)="$event.preventDefault()"
            aria-label="Filter the returned records"
          >
            <label>
              Symbol
              <input
                class="input"
                name="sym"
                [ngModel]="filter().symbol"
                (ngModelChange)="setFilter({ symbol: $event })"
                data-testid="pi-op-symbol"
              />
            </label>
            <label>
              Strategy
              <select
                class="input"
                name="strat"
                [ngModel]="filter().strategyId"
                (ngModelChange)="setFilter({ strategyId: $event })"
                data-testid="pi-op-strategy"
              >
                <option value="">Any</option>
                @for (id of strategyIds(); track id) {
                  <option [value]="'' + id">Strategy #{{ id }}</option>
                }
                @if (filter().strategyId && !strategyIds().includes(+filter().strategyId)) {
                  <option [value]="filter().strategyId">
                    Strategy #{{ filter().strategyId }} (not in this window)
                  </option>
                }
              </select>
            </label>
            <label>
              Reason contains
              <input
                class="input"
                name="reason"
                [ngModel]="filter().reason"
                (ngModelChange)="setFilter({ reason: $event })"
                data-testid="pi-op-reason"
              />
            </label>
            <label>
              Origin
              <select
                class="input"
                name="origin"
                [ngModel]="filter().origin"
                (ngModelChange)="setFilter({ origin: $event })"
              >
                <option value="">Any</option>
                @for (o of origins; track o) {
                  <option [value]="o">{{ o }}</option>
                }
              </select>
            </label>
            <label>
              Decision point
              <select
                class="input"
                name="site"
                [ngModel]="filter().site"
                (ngModelChange)="setFilter({ site: $event })"
              >
                <option value="">Any</option>
                @for (s of sites; track s) {
                  <option [value]="s">{{ siteLabel(s) }}</option>
                }
              </select>
            </label>
            <button type="button" class="btn btn-sm" (click)="clearFilter()">Clear filters</button>
          </form>

          @if (page().total) {
            <div
              class="rk-table-wrap ops-wrap"
              tabindex="0"
              role="region"
              aria-label="Opportunity records table"
            >
              <table class="rk-table" data-testid="pi-op-table">
                <caption class="sr-only">
                  Stream order · decision times in UTC · lots intended / permitted / realised
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Decision (UTC)</th>
                    <th scope="col">Stage</th>
                    <th scope="col">Reason</th>
                    <th scope="col">Strategy</th>
                    <th scope="col">Symbol</th>
                    <th scope="col" class="num">Intended (lots)</th>
                    <th scope="col" class="num">Permitted (lots)</th>
                    <th scope="col" class="num">Realised (lots)</th>
                    <th scope="col">Signal</th>
                    <th scope="col">Order</th>
                    <th scope="col">Decision point</th>
                    <th scope="col">Origin</th>
                    <th scope="col">Mode</th>
                    <th scope="col">Opportunity id</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of page().rows; track r.id) {
                    <tr>
                      <td>{{ utc(r.decisionAtUtc) }}</td>
                      <td><rk-chip [tone]="chipTone(r.stage)" [label]="r.stage" size="sm" /></td>
                      <td class="clip">
                        {{ reasonText(r) || '—' }}
                        @if (r.reasonKey && r.reason) {
                          <code class="sub">{{ r.reasonKey }}</code>
                        }
                      </td>
                      <td>
                        @if (r.strategyId) {
                          <a [routerLink]="['/strategies', r.strategyId]">#{{ r.strategyId }}</a>
                        } @else {
                          —
                        }
                      </td>
                      <td>{{ r.symbol ?? '—' }} {{ r.direction ?? '' }}</td>
                      <td class="num">{{ lots(r.intendedLots) }}</td>
                      <td class="num">{{ lots(r.permittedLots) }}</td>
                      <td class="num">{{ lots(r.realisedLots) }}</td>
                      <td>
                        @if (signalRoute(r.tradeSignalId); as sr) {
                          <a [routerLink]="sr" [attr.data-testid]="'pi-op-signal-' + r.id"
                            >#{{ r.tradeSignalId }}</a
                          >
                        } @else {
                          —
                        }
                      </td>
                      <td>
                        @if (orderRoute(r.orderId); as or) {
                          <a [routerLink]="or" [attr.data-testid]="'pi-op-order-' + r.id"
                            >#{{ r.orderId }}</a
                          >
                        } @else {
                          —
                        }
                      </td>
                      <td class="small">{{ siteLabel(r.site) }}</td>
                      <td class="small">{{ r.origin }}</td>
                      <td class="small">{{ r.mode }}</td>
                      <td
                        ><code>{{ r.opportunityId }}</code></td
                      >
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <nav class="pager" aria-label="Opportunity pages">
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page().page <= 1"
                (click)="pageNo.set(page().page - 1)"
                data-testid="pi-op-prev"
              >
                Previous
              </button>
              <span class="small" data-testid="pi-op-page" aria-live="polite">
                {{ page().from }}–{{ page().to }} of {{ page().total }} (page {{ page().page }} of
                {{ page().pages }})
              </span>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page().page >= page().pages"
                (click)="pageNo.set(page().page + 1)"
                data-testid="pi-op-next"
              >
                Next
              </button>
            </nav>
          } @else if (d.records.length) {
            <p class="muted small" role="status" data-testid="pi-op-none">
              No record matches these filters.
            </p>
          }
        }
      </div>
    </rk-section>
  `,
})
export class PiOpportunitiesPageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly stages = OPPORTUNITY_STAGES;
  readonly presets = PRESETS;
  /** The happy path in stream order, then the two refusals. */
  readonly funnel: OpportunityStage[] = ['Eligible', 'Submitted', 'Filled'];
  readonly refusedStages: OpportunityStage[] = ['Rejected', 'Blocked'];
  readonly limits = LIMITS;
  readonly origins = ORIGINS;
  readonly sites = SITES;
  readonly utc = utc;
  readonly lots = lots;
  readonly reasonText = reasonText;

  readonly from = signal(utcDate(new Date(Date.now() - 7 * 86_400_000).toISOString()));
  readonly to = signal(utcDate(new Date().toISOString()));
  readonly stage = signal<OpportunityStage | ''>('');
  readonly limit = signal(1000);
  readonly filter = signal<OpportunityFilter>({ ...EMPTY_FILTER });
  readonly pageNo = signal(1);

  readonly state = signal<PanelState<AccountOpportunitiesDto>>(LOADING);
  readonly loading = signal(false);
  /** When this page last read the stream (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);
  /** Shown also when the window has no records: the coverage still says why. */
  readonly data = computed(() => {
    const s = this.state();
    return s.status === 'ready' || s.status === 'empty' ? s.data : null;
  });
  readonly filtered = computed<OpportunityRecordView[]>(() =>
    filterOpportunities(this.data()?.records ?? [], this.filter()),
  );
  readonly counts = computed(() => stageCounts(this.filtered()));
  /** The strategies present in the returned window (the strategy filter's choices). */
  readonly strategyIds = computed(() =>
    [
      ...new Set(
        (this.data()?.records ?? []).map((r) => r.strategyId).filter((x): x is number => !!x),
      ),
    ].sort((a, b) => a - b),
  );
  /** The stage funnel over the FILTERED records (each figure says its denominator). */
  readonly kpis = computed<RkKpi[]>(() => {
    const c = this.counts();
    const total = this.filtered().length;
    const of = `of ${num(total)} records`;
    const cov = this.data()?.coverage;
    return [
      { label: 'Eligible', value: num(c.Eligible), unit: 'records', caption: of },
      { label: 'Submitted', value: num(c.Submitted), unit: 'records', caption: of },
      {
        label: 'Filled',
        value: num(c.Filled),
        unit: 'records',
        caption: c.Submitted
          ? `fill rate ${ratioPct(c.Filled, c.Submitted)} of submitted`
          : 'nothing submitted',
      },
      {
        label: 'Rejected / blocked',
        value: `${num(c.Rejected)} / ${num(c.Blocked)}`,
        unit: 'records',
        caption: total
          ? `${ratioPct(c.Rejected + c.Blocked, total)} of ${num(total)} records`
          : 'no record',
        tone: c.Rejected + c.Blocked > 0 ? 'warn' : undefined,
      },
      {
        label: 'Coverage',
        value: cov ? (cov.complete ? 'Complete' : 'Incomplete') : null,
        caption: cov ? `${cov.gaps.length} period(s) without evidence` : 'not sent',
        tone: cov && !cov.complete ? 'warn' : undefined,
      },
    ];
  });
  readonly page = computed(() => pageOf(this.filtered(), this.pageNo(), PAGE_SIZE));

  ngOnInit(): void {
    this.readQuery();
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('opportunities').subscribe((t) => {
        if (
          t.cause !== 'poll' &&
          (!t.event ||
            t.event.tradingAccountId == null ||
            t.event.tradingAccountId === this.ctx.accountId())
        )
          this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    if (!quiet) this.pageNo.set(1);
    this.api
      .opportunities(id, {
        from: dateInputToIso(this.from()),
        to: dateInputToIso(this.to(), true),
        stage: this.stage() || null,
        limit: this.limit(),
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.readAt.set(new Date().toISOString());
          this.state.set(
            envelopeState(
              r,
              'The engine refused the opportunity stream.',
              (d) => !d?.records?.length,
            ),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the opportunity stream.'));
        },
      });
  }

  /** Window and stage go to the engine; every filter is kept in the URL (Back keeps it, a link shares it). */
  apply(): void {
    this.syncQuery();
    this.load();
  }

  preset(days: number): void {
    this.from.set(utcDate(new Date(Date.now() - days * DAY_MS).toISOString()));
    this.to.set(utcDate(new Date().toISOString()));
    this.apply();
  }

  setFilter(p: Partial<OpportunityFilter>): void {
    this.filter.set({ ...this.filter(), ...p });
    this.pageNo.set(1);
    this.syncQuery();
  }

  clearFilter(): void {
    this.filter.set({ ...EMPTY_FILTER });
    this.pageNo.set(1);
    this.syncQuery();
  }

  /** Read the filters a shared link / Back carries (anything malformed is ignored and the default kept). */
  private readQuery(): void {
    const from = queryText(this.route, 'from');
    const to = queryText(this.route, 'to');
    if (DATE_RE.test(from)) this.from.set(from);
    if (DATE_RE.test(to)) this.to.set(to);
    const stage = queryText(this.route, 'stage');
    if ((OPPORTUNITY_STAGES as readonly string[]).includes(stage))
      this.stage.set(stage as OpportunityStage);
    const limit = Number(queryText(this.route, 'limit'));
    if (LIMITS.includes(limit)) this.limit.set(limit);
    this.filter.set({
      symbol: queryText(this.route, 'symbol'),
      strategyId: queryText(this.route, 'strategy'),
      reason: queryText(this.route, 'reason'),
      origin: queryText(this.route, 'origin'),
      site: queryText(this.route, 'site'),
    });
  }

  private syncQuery(): void {
    const f = this.filter();
    writeQuery(this.router, this.route, {
      from: this.from(),
      to: this.to(),
      stage: this.stage(),
      limit: this.limit() === 1000 ? null : this.limit(),
      symbol: f.symbol.trim(),
      strategy: f.strategyId,
      reason: f.reason.trim(),
      origin: f.origin,
      site: f.site,
    });
  }

  tone(s: string): string {
    return STAGE_TONE[s as OpportunityStage] ?? 'muted';
  }

  chipTone(s: string): RkTone {
    const t = this.tone(s);
    return t === 'muted' ? 'neutral' : (t as RkTone);
  }

  siteLabel(s: string): string {
    return spaced(s);
  }

  signalRoute(id: number | null) {
    return tradingRoute.signal(id);
  }

  orderRoute(id: number | null) {
    return tradingRoute.order(id);
  }

  availability(k: string): string {
    return availabilityLabel(k);
  }
}
