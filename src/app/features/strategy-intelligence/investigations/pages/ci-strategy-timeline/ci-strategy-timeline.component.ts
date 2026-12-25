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
import { ActivatedRoute, Router, RouterLink, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkKpiStripComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  ofTotal,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';
import { IDLE, LOADING, type PanelState } from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { CiTimelineComponent } from '../../components/ci-timeline/ci-timeline.component';
import {
  INVESTIGATION_AREA,
  areaCounts,
  asOfInput,
  asOfParam,
  asOfQuery,
  causeState,
  readFailure,
  readState,
  strategyWords,
  viewStatus,
} from '../../model/investigation-logic';
import { InvestigationActivityService } from '../../services/investigation-activity.service';
import { InvestigationApiService } from '../../services/investigation-api.service';
import type { StrategyInvestigation, StrategyTimeline } from '../../types/investigation.types';

/** How many recent investigations the idle page reads for its "choose a strategy" list. */
const RECENT = 50;

/**
 * One strategy's stitched timeline (`GET strategies/{strategyId}/timeline?asOf`, smx.read): Studio, memory, Designer, Critic,
 * portfolio (with portfolio.read), risk, execution and market in one place, each record at its own time. `?asOf` is in the
 * URL — read on mount, written by Open and KEPT when Open moves to another strategy (the route remounts per strategy: the
 * old page read "now" after a move, release fix 2026-12-22) — and carried on every link out. A strategy created by hidden
 * research reads `-14` — "hidden from you or does not exist"; a hidden item inside it is counted by the engine only
 * (`withheld`). The idle page offers the strategies of the latest investigations (`GET investigations/list`).
 */
@Component({
  selector: 'app-ci-strategy-timeline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkKpiStripComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    CiTimelineComponent,
  ],
  styleUrls: ['../../styles/ci.scss'],
  template: `
    <rk-page-shell
      [eyebrow]="strategyId() ? 'Strategy timeline · ' + strategyLabel() : 'Strategy timeline'"
      [title]="strategyId() ? titleText() : 'Choose a strategy'"
      lede="Every capability's records for one strategy, in the engine's order, each at its own time — and what is hidden from you, counted by the engine."
      [rail]="!!strategyId()"
      railLabel="Related records"
    >
      <ng-container rkActions>
        @if (strategyId()) {
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        }
      </ng-container>

      <form
        class="ci-form"
        (ngSubmit)="open()"
        aria-label="Choose a strategy"
        data-testid="ci-st-form"
      >
        <label class="ci-field">
          Strategy id
          <input
            class="ci-input ci-id"
            name="sid"
            inputmode="numeric"
            [(ngModel)]="strategyText"
            data-testid="ci-st-strategy"
          />
        </label>
        <label class="ci-field">
          As of (UTC)
          <input
            class="ci-input"
            type="datetime-local"
            name="asof"
            [(ngModel)]="asOfText"
            data-testid="ci-st-asof"
          />
        </label>
        <button type="submit" class="btn btn-sm" data-testid="ci-st-open">Open</button>
      </form>
      @if (problem()) {
        <p class="ci-problems" role="alert" data-testid="ci-st-problem">{{ problem() }}</p>
      }
      @if (asOf(); as a) {
        <p class="ci-notice ci-notice--info" role="note" data-testid="ci-st-asof-notice">
          <span
            >Viewing as known at <strong>{{ stamp(a) }}</strong> — live updates are off.</span
          >
          @if (strategyId()) {
            <a [routerLink]="[area, 'strategies', strategyId()]" data-testid="ci-st-now"
              >Back to now</a
            >
          }
        </p>
      }
      @if (stale(); as m) {
        <p class="ci-stale" role="status" data-testid="ci-st-stale">
          <span><strong>Could not refresh</strong> — {{ m }} Showing what was read before.</span>
          <button type="button" class="btn btn-sm" (click)="load()">Retry</button>
        </p>
      }

      @if (!strategyId()) {
        <rk-section
          title="Strategies with investigations"
          [count]="recent().length || null"
          countNoun="strategies"
          [hint]="'From the latest ' + recentRead() + ' investigations visible to you.'"
          testId="ci-st-recent"
        >
          @if (recentState().status === 'loading') {
            <rk-skeleton shape="table" [count]="3" label="Loading recent investigations…" />
          } @else if (recent().length) {
            <ul class="links">
              @for (r of recent(); track r.strategyId) {
                <li>
                  <span class="k"
                    >{{ r.count }} {{ r.count === 1 ? 'investigation' : 'investigations' }}</span
                  >
                  <a
                    [routerLink]="[area, 'strategies', r.strategyId]"
                    [queryParams]="asOfLink()"
                    [attr.data-testid]="'ci-st-recent-' + r.strategyId"
                    >{{
                      r.name ? r.name + ' (#' + r.strategyId + ')' : 'Strategy #' + r.strategyId
                    }}</a
                  >
                </li>
              }
            </ul>
          } @else {
            <rk-state
              status="empty"
              [compact]="true"
              title="No investigation visible to you yet"
              emptyText="Give a strategy id above: every strategy has a timeline, investigated or not."
            />
          }
        </rk-section>
      } @else {
        @if (state().status === 'loading') {
          <rk-skeleton shape="kpis" [count]="5" label="Loading the timeline…" />
          <rk-skeleton shape="table" [count]="6" />
        } @else if (status(); as st) {
          <rk-state
            [status]="st"
            [message]="state().message"
            permission="smx.read"
            why="it is the key that reads strategy timelines"
            (retry)="load()"
          />
        }
        @if (state().data; as t) {
          <div data-testid="ci-st-kpis">
            <rk-kpi-strip
              [kpis]="kpis()"
              label="Timeline at a glance"
              [asOf]="t.asOfUtc ?? readTime()"
              source="engine strategy timeline"
            />
          </div>
          <rk-section
            title="Timeline"
            [count]="t.entries.length"
            countNoun="entries"
            hint="Choose areas to narrow the list; the engine's order is kept."
            testId="ci-st-timeline"
          >
            <app-ci-timeline [timeline]="t" [asOf]="asOf()" />
          </rk-section>
        }
      }
      <ng-container rkRail>
        @if (strategyId()) {
          <rk-section title="Related records" testId="ci-st-related">
            <ul class="links">
              <li>
                <span class="k">Strategy</span>
                <a [routerLink]="['/strategies', strategyId()]" data-testid="ci-st-strategy-link">{{
                  strategyCap()
                }}</a>
              </li>
              <li>
                <span class="k">SX-4 dossier</span>
                <a
                  [routerLink]="['/strategy-intelligence/dossier/strategies', strategyId()]"
                  [queryParams]="asOfLink()"
                  data-testid="ci-st-dossier"
                  >Dossier</a
                >
              </li>
              <li>
                <span class="k">SX-6 investigations</span>
                <a
                  [routerLink]="area"
                  [queryParams]="withAsOf({ strategyId: strategyId()! })"
                  data-testid="ci-st-investigations"
                  >Investigations of this strategy</a
                >
              </li>
              @if (latest(); as l) {
                <li>
                  <span class="k">Latest investigation</span>
                  <a
                    [routerLink]="[area, l.id]"
                    [queryParams]="asOfLink()"
                    data-testid="ci-st-latest"
                    >#{{ l.id }} · {{ causeLabel(l.cause) }}</a
                  >
                </li>
              }
              @if (canManage) {
                <li>
                  <span class="k">Ask</span>
                  <a
                    [routerLink]="[area, 'ask']"
                    [queryParams]="{ strategyId: strategyId() }"
                    data-testid="ci-st-ask"
                    >Ask about this strategy</a
                  >
                </li>
              }
              <li>
                <span class="k">SX-4 retirement reviews</span>
                <a
                  [routerLink]="'/strategy-intelligence/dossier/retirements'"
                  [queryParams]="withAsOf({ strategyId: strategyId()! })"
                  >Retirement reviews</a
                >
              </li>
              <li>
                <span class="k">SX-5 decomposition</span>
                <a
                  [routerLink]="'/strategy-intelligence/execution/strategy'"
                  [queryParams]="withAsOf({ strategyId: strategyId()! })"
                  >Execution cost decomposition</a
                >
              </li>
              <li>
                <span class="k">SX-5 divergences</span>
                <a
                  [routerLink]="'/strategy-intelligence/execution/divergences'"
                  [queryParams]="withAsOf({ strategyId: strategyId()! })"
                  >Divergences</a
                >
              </li>
              @for (r of state().data?.researchInvestigations ?? []; track r) {
                <li>
                  <span class="k">RI investigation</span>
                  <a
                    [routerLink]="['/research-studio/intelligence/investigations', r]"
                    [queryParams]="asOfLink()"
                    >RI investigation #{{ r }}</a
                  >
                </li>
              }
            </ul>
          </rk-section>
        }
      </ng-container>
    </rk-page-shell>
  `,
})
export class CiStrategyTimelinePageComponent implements OnInit {
  private readonly api = inject(InvestigationApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(InvestigationActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = INVESTIGATION_AREA;
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  strategyText = '';
  /** The form's as-of (datetime-local, read as UTC); `asOf` is what the URL says. */
  asOfText = '';
  readonly strategyId = signal<number | null>(null);
  readonly asOf = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<StrategyTimeline>>(IDLE);
  readonly stale = signal<string | null>(null);
  readonly readTime = signal<string | null>(null);
  /** The strategy's investigations (latest first) — or, idle, the latest investigations of any strategy. */
  readonly recentState = signal<PanelState<PagedData<StrategyInvestigation>>>(IDLE);

  readonly status = computed(() => {
    const s = viewStatus(this.state().status);
    return s === 'loading' ? null : s;
  });
  readonly asOfLink = computed(() => asOfQuery(this.asOf()));
  readonly latest = computed(() => this.recentState().data?.data?.[0] ?? null);
  readonly recentRead = computed(() => this.recentState().data?.data?.length ?? 0);
  readonly recent = computed(() => {
    const m = new Map<number, { count: number; name: string | null }>();
    for (const x of this.recentState().data?.data ?? []) {
      const e = m.get(x.strategyId);
      m.set(x.strategyId, { count: (e?.count ?? 0) + 1, name: e?.name ?? x.strategyName ?? null });
    }
    return [...m.entries()].map(([strategyId, e]) => ({
      strategyId,
      count: e.count,
      name: e.name,
    }));
  });

  /** The strategy in the engine's words (UX gaps 2026-12-23: the timeline carries its name and symbol); "strategy #N" before it is read. */
  readonly strategyLabel = computed(() => {
    const id = this.strategyId();
    const t = this.state().data;
    return id ? strategyWords(t && t.strategyId === id ? t : { strategyId: id }) : '';
  });
  readonly strategyCap = computed(
    () => this.strategyLabel().charAt(0).toUpperCase() + this.strategyLabel().slice(1),
  );
  readonly titleText = computed(() => `${this.strategyCap()} across every capability`);

  readonly kpis = computed<RkKpi[]>(() => {
    const t = this.state().data;
    if (!t) return [];
    const counts = areaCounts(t.entriesByArea);
    const withRecords = counts.filter((c) => c.count > 0).length;
    const latest = this.latest();
    return [
      {
        label: 'Entries',
        value: t.entries.length,
        unit: 'entries',
        caption: 'visible to you',
        testId: 'ci-st-kpi-entries',
      },
      {
        label: 'Areas with records',
        value: ofTotal(withRecords, counts.length),
        caption: 'of every capability',
        testId: 'ci-st-kpi-areas',
      },
      {
        label: 'Hidden from you',
        value: t.withheld.length,
        unit: t.withheld.length === 1 ? 'item' : 'items',
        caption: 'as the engine counts them',
        tone: t.withheld.length ? 'hidden' : undefined,
        testId: 'ci-st-kpi-hidden',
      },
      {
        label: 'Research stitched in',
        value: t.researchInvestigations.length,
        unit: 'RI investigations',
        testId: 'ci-st-kpi-research',
      },
      {
        label: 'Latest investigation',
        value: latest ? `#${latest.id}` : null,
        caption: latest
          ? causeState(latest.cause).label
          : this.recentState().status === 'loading'
            ? 'loading'
            : 'none visible to you',
        testId: 'ci-st-kpi-latest',
      },
    ];
  });

  ngOnInit(): void {
    const snap = this.route.snapshot;
    const id = positiveId(snap.paramMap.get('strategyId'));
    this.asOf.set(asOfParam(snap.queryParamMap.get('asOf')));
    this.asOfText = asOfInput(this.asOf());
    if (id) {
      this.strategyId.set(id);
      this.strategyText = String(id);
    }
    // The same strategy with another `?asOf` (Open with a new date, "Back to now") keeps this instance: re-read on change.
    const q$ = this.route.queryParamMap ?? of(snap.queryParamMap ?? convertToParamMap({}));
    let first = true;
    const sub = q$.subscribe((q) => {
      const a = asOfParam(q.get('asOf'));
      if (first) {
        first = false;
        this.load();
        return;
      }
      if (a !== this.asOf()) {
        this.asOf.set(a);
        this.asOfText = asOfInput(a);
        this.load();
      }
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const live = this.activity
        .changes('timeline')
        .subscribe(() => !this.loading() && !this.asOf() && this.load(true));
      this.destroyRef.onDestroy(() => live.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  causeLabel(c: string): string {
    return causeState(c).label;
  }

  withAsOf(q: Record<string, string | number>): Record<string, string | number> {
    const a = this.asOf();
    return a ? { ...q, asOf: a } : q;
  }

  /**
   * Opens the typed strategy AS OF the typed instant, both in the URL. Another strategy remounts the route — the new page
   * reads `?asOf` from the URL, so the as-of survives the move; the same strategy re-reads through the query.
   */
  open(): void {
    const id = positiveId(this.strategyText.trim());
    if (id === null) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    if (this.asOfText && !asOfIso(this.asOfText)) {
      this.problem.set('"As of" is not a valid date and time.');
      return;
    }
    this.problem.set(null);
    const asOf = asOfIso(this.asOfText);
    void this.router
      .navigate([this.area, 'strategies', id], { queryParams: asOf ? { asOf } : {} })
      .then((moved) => {
        if (!moved) this.load();
      })
      .catch(() => this.load());
  }

  load(quiet = false): void {
    this.loadInvestigations();
    const id = this.strategyId();
    if (id === null) return;
    const keep = quiet && this.state().status === 'ready';
    if (!keep) this.state.set(LOADING);
    this.loading.set(true);
    this.api.strategyTimeline(id, this.asOf()).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = readState(r, 'The timeline could not be read.', 'strategy', () => false);
        if (keep && s.status !== 'ready') {
          this.stale.set(s.message ?? 'The engine did not answer.');
          return;
        }
        this.stale.set(null);
        this.readTime.set(new Date().toISOString());
        this.state.set(s);
      },
      error: (e) => {
        this.loading.set(false);
        const s = readFailure<StrategyTimeline>(e, 'The timeline could not be read.', 'strategy');
        if (keep) {
          this.stale.set(s.message ?? 'The timeline could not be read.');
          return;
        }
        this.state.set(s);
      },
    });
  }

  /** The strategy's latest investigations (or, idle, the latest of any strategy) — the existing list read, as of the page. */
  private loadInvestigations(): void {
    const id = this.strategyId();
    if (this.recentState().status !== 'ready') this.recentState.set(LOADING);
    this.api
      .investigations({
        strategyId: id,
        asOf: this.asOf(),
        currentPage: 1,
        itemCountPerPage: id ? 5 : RECENT,
      })
      .subscribe({
        next: (r) =>
          this.recentState.set(
            readState(r, 'The investigations could not be read.', 'list', () => false),
          ),
        error: (e) =>
          this.recentState.set(
            readFailure<PagedData<StrategyInvestigation>>(
              e,
              'The investigations could not be read.',
              'list',
            ),
          ),
      });
  }
}
