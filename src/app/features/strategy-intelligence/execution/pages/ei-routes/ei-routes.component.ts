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

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  RkTimelineComponent,
  num,
  utcStamp,
  type RkTimelineItem,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import {
  EiSegmentedComponent,
  EiVenueControlComponent,
} from '../../components/ei-controls/ei-controls.component';
import {
  EiRouteCardComponent,
  RI_STOP,
} from '../../components/ei-route-card/ei-route-card.component';
import { EXECUTION_AREA, RI_INVESTIGATION, RI_QUESTION } from '../../model/execution-logic';
import {
  classState,
  eiStatus,
  keepOnQuietFailure,
  routeStateOf,
  venueOf,
  venueState,
  type EiVenue,
} from '../../model/execution-view';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import {
  ROUTE_STATES,
  type ExecutionRoute,
  type ExecutionRouteDetail,
  type ExecutionRouteTotals,
  type PagedWithTotals,
} from '../../types/execution.types';

type RouteList = PagedWithTotals<ExecutionRoute, ExecutionRouteTotals>;

/**
 * Routes to research (`GET routes/list`, smx.read; FR-X20): each routable divergence became ONE RI question and ONE
 * Queued investigation on the `execution` track (one per strategy | symbol | venue | class, ever), open first — with its
 * programme, RI-10 stop and reopen history. A row opens the full route card and its history in a split view; `?id=`
 * highlights and opens that route — read by id (`GET routes/{id}`) when it is not on the page shown, so a link always
 * opens it (`-14` = hidden from you or does not exist, no Retry). `?strategyId=`, `?state=` and `?venue=` are the
 * engine's filters (read AND written); the state chips and the summary are the engine's `totals`. The engine removes
 * routes that name research hidden from the viewer before counting — the page says so and never counts them.
 */
@Component({
  selector: 'app-ei-routes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    RkTimelineComponent,
    EiRouteCardComponent,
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
      .open-btn {
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        font-weight: 600;
        color: var(--accent);
        cursor: pointer;
      }
      .open-btn:hover {
        text-decoration: underline;
      }
      .open-btn:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .drawer-k {
        margin: 14px 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <rk-split-view
      [open]="!!selected() || !!wantedId()"
      [title]="
        selected()
          ? 'Route #' + selected()!.id + ' · ' + selected()!.symbol
          : wantedId()
            ? 'Route #' + wantedId()
            : 'Route'
      "
      [eyebrow]="selected() ? 'Route to research · strategy #' + selected()!.strategyId : null"
      testId="ei-rt-detail"
      (closed)="close()"
    >
      <rk-section
        title="Routes to research"
        [level]="2"
        [count]="state().data ? total() : null"
        countNoun="routes"
        hint="SMX proposes and never applies: a route asks research a question; the discovery queues admit it like any other. Routes that name research hidden from you are not listed (and not counted)."
        [flush]="true"
      >
        <ng-container rkToolbar>
          <ei-venue-control
            label="Venue"
            [value]="venue"
            testId="ei-rt-venue"
            (changed)="setVenue($event)"
          />
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <div class="filter-block">
          <form class="ei-filters" (ngSubmit)="apply()" aria-label="Filter routes">
            <label>
              Strategy id
              <input
                class="input id"
                name="strategy"
                inputmode="numeric"
                [(ngModel)]="strategy"
                data-testid="ei-rt-strategy"
              />
            </label>
            <button type="submit" class="btn btn-sm">Apply</button>
          </form>
          <ei-segmented
            label="State"
            [options]="stateOptions()"
            [value]="routeState"
            testId="ei-rt-state"
            (changed)="setState($event)"
          />
          @if (problem()) {
            <p class="problem" role="alert">{{ problem() }}</p>
          }
          @if (totals(); as t) {
            <p class="hint" data-testid="ei-rt-totals">
              {{ num(t.total) }} {{ t.total === 1 ? 'route' : 'routes' }} visible to you ·
              @for (c of classTotals(); track c.key; let last = $last) {
                {{ c.label }} {{ num(c.n) }}{{ last ? '' : ' ·' }}
              }
              (counted by the engine over every page)
            </p>
          }
        </div>
        @if (state().status === 'loading' && !state().data) {
          <rk-skeleton shape="table" [count]="5" label="Loading the routes…" />
        }
        <div class="st-pad">
          <rk-state
            [status]="st()"
            [message]="state().message"
            emptyText="No divergence has been routed to research (or every route names research hidden from you)."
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
          <div class="rk-table-wrap tall" tabindex="0" role="region" aria-label="Routes table">
            <table class="rk-table" data-testid="ei-rt-table">
              <caption class="sr-only">Divergences routed to research, open first</caption>
              <thead>
                <tr>
                  <th scope="col">Route</th>
                  <th scope="col">Strategy</th>
                  <th scope="col">Symbol</th>
                  <th scope="col">Venue</th>
                  <th scope="col">Class</th>
                  <th scope="col">State</th>
                  <th scope="col">Question</th>
                  <th scope="col">Investigation</th>
                  <th scope="col">Stop</th>
                  <th scope="col" class="num">Reopens</th>
                  <th scope="col">Divergences</th>
                  <th scope="col">Updated (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.id) {
                  <tr
                    [attr.data-testid]="'ei-rt-row-' + r.id"
                    [class.rk-row-active]="selected()?.id === r.id"
                  >
                    <td>
                      <button
                        type="button"
                        class="open-btn"
                        [attr.data-testid]="'ei-rt-open-' + r.id"
                        (click)="open(r)"
                      >
                        Route #{{ r.id }}
                      </button>
                    </td>
                    <td
                      ><a class="link" [routerLink]="['/strategies', r.strategyId]"
                        >Strategy #{{ r.strategyId }}</a
                      ></td
                    >
                    <td>{{ r.symbol }}</td>
                    <td><rk-chip size="sm" [state]="venue$(r.isPaperAccount)" /></td>
                    <td><rk-chip size="sm" [state]="cls(r.classification)" /></td>
                    <td><rk-chip size="sm" [state]="rstate(r.state)" /></td>
                    <td>
                      @if (r.researchQuestionId) {
                        <a class="link" [routerLink]="[question, r.researchQuestionId]"
                          >Question #{{ r.researchQuestionId }}</a
                        >
                      } @else {
                        <span class="muted">pending</span>
                      }
                    </td>
                    <td>
                      @if (r.investigationId) {
                        <a class="link" [routerLink]="[investigation, r.investigationId]"
                          >Investigation #{{ r.investigationId }}</a
                        >
                      } @else {
                        <span class="muted">none yet</span>
                      }
                    </td>
                    <td>
                      @if (r.stopRecordId) {
                        <a class="link" [routerLink]="[stop, r.stopRecordId]"
                          >Stop #{{ r.stopRecordId }}</a
                        >
                      }
                      @if (r.stoppedAtUtc) {
                        <span class="sub">{{ stamp(r.stoppedAtUtc) }}</span>
                      }
                      @if (!r.stopRecordId && !r.stoppedAtUtc) {
                        <span class="muted">not stopped</span>
                      }
                    </td>
                    <td class="num">
                      {{ num(r.reopenCount) }}
                      @if (r.lastReopenDecision) {
                        <span class="sub">last: {{ r.lastReopenDecision }}</span>
                      }
                    </td>
                    <td>
                      <a class="link" [routerLink]="[area, 'divergences', r.firstDivergenceId]"
                        >#{{ r.firstDivergenceId }}</a
                      >
                      →
                      <a class="link" [routerLink]="[area, 'divergences', r.lastDivergenceId]"
                        >latest #{{ r.lastDivergenceId }}</a
                      >
                    </td>
                    <td>{{ stamp(r.updatedAtUtc) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (!canIntel) {
            <p class="hint st-pad"
              >Question, investigation and stop pages are Research Intelligence pages: they need
              intel.read.</p
            >
          }
          <div class="pager" role="navigation" aria-label="Pages of routes">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
              >Previous</button
            >
            <span
              >Page {{ page() }} of {{ pages() }} · {{ num(total()) }} routes visible to you</span
            >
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

      <div rkDetail>
        @if (selected(); as r) {
          <app-ei-route-card [route]="r" [columns]="2" [linkSelf]="false" />
          <p class="drawer-k">History of this route</p>
          <rk-timeline [items]="timeline()" emptyText="No dated event on the record." />
        } @else if (wantedId()) {
          @if (detail().status === 'loading') {
            <rk-skeleton shape="facts" [count]="4" [label]="'Reading route #' + wantedId() + '…'" />
          } @else {
            <rk-state
              [status]="detailStatus()"
              [title]="detail().status === 'notFound' ? 'Hidden from you or does not exist' : null"
              [message]="detail().message"
              permission="smx.read"
              testId="ei-rt-detail-state"
              (retry)="loadDetail()"
            />
          }
        }
      </div>
    </rk-split-view>
  `,
})
export class EiRoutesPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = EXECUTION_AREA;
  readonly question = RI_QUESTION;
  readonly investigation = RI_INVESTIGATION;
  readonly stop = RI_STOP;
  readonly canIntel = this.auth.hasPermission(Permission.IntelRead);
  readonly cls = classState;
  readonly rstate = routeStateOf;
  readonly venue$ = venueState;
  readonly num = num;
  readonly size = 50;
  /** The state chips, each with the engine's count over every other filter (`totals.byState`). */
  readonly stateOptions = computed(() => {
    const by = this.totals()?.byState ?? null;
    const n = (k: string) => (by && typeof by[k] === 'number' ? ` · ${num(by[k])}` : '');
    const any = by ? ` · ${num(Object.values(by).reduce((a, b) => a + b, 0))}` : '';
    return [
      { value: '', label: 'Any' + any },
      ...ROUTE_STATES.map((s) => ({ value: s, label: s + n(s) })),
    ];
  });
  strategy = '';
  routeState = '';
  venue: EiVenue = 'both';
  readonly page = signal(1);
  readonly wantedId = signal<number | null>(null);
  readonly selected = signal<ExecutionRoute | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly stale = signal<string | null>(null);
  readonly state = signal<PanelState<RouteList>>(LOADING);
  /** `GET routes/{id}` for a `?id=` that is not on the page shown (another page, filtered out, or hidden: -14). */
  readonly detail = signal<PanelState<ExecutionRouteDetail>>({
    status: 'idle',
    data: null,
    message: null,
  });
  readonly detailStatus = computed(() => eiStatus(this.detail()));
  readonly totals = computed(() => this.state().data?.totals ?? null);
  readonly classTotals = computed(() =>
    Object.entries(this.totals()?.byClassification ?? {})
      .filter(([, n]) => n > 0)
      .map(([key, n]) => ({ key, n, label: classState(key).label })),
  );
  readonly st = computed(() => {
    const s = this.state();
    return s.status === 'loading' && !s.data ? null : eiStatus(s);
  });
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size)));

  /** The route's history from the dates on its record (created → updated / stopped), in time order. */
  readonly timeline = computed<RkTimelineItem[]>(() => {
    const r = this.selected();
    if (!r) return [];
    const items: RkTimelineItem[] = [
      {
        id: 'created',
        at: r.createdAtUtc,
        kind: 'Created',
        title: `From divergence #${r.firstDivergenceId}`,
        route: [EXECUTION_AREA, 'divergences', r.firstDivergenceId],
        routeText: `Divergence #${r.firstDivergenceId}`,
        tone: 'info',
      },
    ];
    if (r.researchQuestionId)
      items.push({
        id: 'routed',
        at: null,
        kind: 'Routed',
        title: `RI question #${r.researchQuestionId}`,
        route: [RI_QUESTION, r.researchQuestionId],
        routeText: `Question #${r.researchQuestionId}`,
        tone: 'info',
      });
    if (r.stoppedAtUtc || r.stopRecordId)
      items.push({
        id: 'stopped',
        at: r.stoppedAtUtc,
        kind: 'Stopped',
        title: 'Back within the assumption (RI-10)',
        route: r.stopRecordId ? [RI_STOP, r.stopRecordId] : undefined,
        routeText: r.stopRecordId ? `Stop #${r.stopRecordId}` : undefined,
        tone: 'neutral',
      });
    if (r.reopenCount)
      items.push({
        id: 'reopened',
        at: null,
        kind: 'Reopened',
        title: `${r.reopenCount} ${r.reopenCount === 1 ? 'time' : 'times'}`,
        detail: r.lastReopenEventKey
          ? `last ${r.lastReopenEventKey}${r.lastReopenDecision ? ': ' + r.lastReopenDecision : ''}`
          : null,
        tone: 'warn',
      });
    items.push({
      id: 'updated',
      at: r.updatedAtUtc,
      kind: 'Updated',
      title: `Latest divergence #${r.lastDivergenceId}`,
      route: [EXECUTION_AREA, 'divergences', r.lastDivergenceId],
      routeText: `Divergence #${r.lastDivergenceId}`,
      state: routeStateOf(r.state),
    });
    return items;
  });

  stamp(iso: string | null | undefined): string {
    return iso ? utcStamp(iso) : 'unknown';
  }

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('strategyId') ?? '';
    const st = q?.get('state') ?? '';
    this.routeState = (ROUTE_STATES as readonly string[]).includes(st) ? st : '';
    this.wantedId.set(positiveId(q?.get('id') ?? ''));
    this.venue = venueOf(q?.get('venue'));
    const p = positiveId(q?.get('page') ?? '');
    if (p) this.page.set(p);
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('routes')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  open(r: ExecutionRoute): void {
    this.selected.set(r);
    this.wantedId.set(r.id);
    this.writeUrl();
  }

  close(): void {
    this.selected.set(null);
    this.wantedId.set(null);
    this.detail.set({ status: 'idle', data: null, message: null });
    this.writeUrl();
  }

  setVenue(v: EiVenue): void {
    this.venue = v;
    this.apply();
  }

  /** Reads the wanted route by id (it opens whatever page or filter the list shows). */
  loadDetail(): void {
    const id = this.wantedId();
    if (!id) return;
    this.detail.set(LOADING);
    this.api.route(id).subscribe({
      next: (r) => {
        const next = envelopeState(r, `The engine refused route #${id}.`, (d) => !d?.route);
        this.detail.set(next);
        if (next.status === 'ready' && next.data && this.wantedId() === id)
          this.selected.set(next.data.route);
      },
      error: (e) => this.detail.set(failureState(e, `Could not load route #${id}.`)),
    });
  }

  setState(s: string): void {
    this.routeState = s;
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

  load(quiet = false): void {
    const strategyId = positiveId(this.strategy.trim());
    if (this.strategy.trim() && strategyId === null) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    if (!quiet) this.writeUrl();
    this.loading.set(true);
    const prev = this.state();
    if (!quiet || prev.status !== 'ready') this.state.set(LOADING);
    this.api
      .routes({
        strategyId,
        state: this.routeState || null,
        venue: this.venue === 'both' ? null : this.venue,
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) =>
          this.settle(
            prev,
            envelopeState(r, 'The engine refused the routes.', (d) => !d?.data?.length),
            quiet,
          ),
        error: (e) => this.settle(prev, failureState(e, 'Could not load the routes.'), quiet),
      });
  }

  private settle(prev: PanelState<RouteList>, next: PanelState<RouteList>, quiet: boolean): void {
    this.loading.set(false);
    const k = keepOnQuietFailure(prev, next, quiet);
    this.state.set(k.state);
    this.stale.set(k.stale);
    // `?id=` opens that route; a re-read refreshes the open one in place.
    const want = this.wantedId();
    const hit = want ? ((k.state.data?.data ?? []).find((r) => r.id === want) ?? null) : null;
    if (hit) this.selected.set(hit);
    else if (want && this.selected()?.id !== want && this.detail().status !== 'loading')
      this.loadDetail();
  }

  private writeUrl(): void {
    void this.router
      .navigate([], {
        replaceUrl: true,
        queryParams: {
          strategyId: positiveId(this.strategy.trim()),
          state: this.routeState || null,
          id: this.wantedId(),
          venue: this.venue === 'both' ? null : this.venue,
          page: this.page() > 1 ? this.page() : null,
        },
      })
      .catch(() => undefined);
  }
}
