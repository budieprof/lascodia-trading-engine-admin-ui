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
import {
  ActivatedRoute,
  Router,
  RouterLink,
  convertToParamMap,
  type ParamMap,
} from '@angular/router';
import { of } from 'rxjs';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkKpiStripComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  ofTotal,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';
import { LOADING, type PanelState } from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import {
  INVESTIGATION_AREA,
  asOfInput,
  asOfParam,
  asOfQuery,
  causeState,
  causeText,
  criticState,
  evidenceCount,
  readFailure,
  readState,
  selectedBudgetTitle,
  stateState,
  viewStatus,
} from '../../model/investigation-logic';
import { InvestigationActivityService } from '../../services/investigation-activity.service';
import { InvestigationApiService } from '../../services/investigation-api.service';
import {
  CROSS_CAUSES,
  CROSS_STATES,
  type StrategyInvestigation,
  type StrategyInvestigationTotals,
} from '../../types/investigation.types';

const SIZES = [25, 50, 100, 200] as const;
const DEFAULT_SIZE = 50;

/** One row as the table reads it — everything derived from the row the engine sent, nothing else. */
interface Row {
  x: StrategyInvestigation;
  evidence: { present: number; total: number } | null;
  budgetTitle: string | null;
}

/**
 * Cross-capability investigations (`GET investigations/list`, smx.read): newest first, filterable by strategy, cause, state
 * and "as of" an instant — every filter, the page, its size and the as-of live in the query string (read AND written), so a
 * shared or reloaded URL shows the same rows and other SMX areas can deep-link (`?strategyId`, `?cause`, `?state`,
 * `?asOf`, `?page`). Each row leads with the question and the summary; the figures are the engine's `totals` over every
 * investigation the filters select (engine 52637aa35) — never counted over the page shown. The engine removes the investigations of strategies created by hidden research and those asked from a hidden
 * investigation from the list AND the total — the console never infers them.
 */
@Component({
  selector: 'app-ci-investigations',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkKpiStripComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
  ],
  styleUrls: ['../../styles/ci.scss'],
  template: `
    <rk-page-shell
      title="Why strategies weakened"
      [eyebrow]="eyebrow()"
      lede="One row per diagnosis: the cause the engine derived from the strategy's records, whether the evidence it requires appeared, what was done within authority and which investigation deserves the next budget."
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>

      @if (appliedAsOf(); as a) {
        <p class="ci-notice ci-notice--info" role="note" data-testid="ci-l-asof-notice">
          <span
            >Viewing as known at <strong>{{ stamp(a) }}</strong> — live updates are off.</span
          >
          <a [routerLink]="area" [queryParams]="nowQuery()" data-testid="ci-l-now">Back to now</a>
        </p>
      }

      @if (rows().length) {
        <div data-testid="ci-l-kpis">
          <rk-kpi-strip
            [kpis]="kpis()"
            label="Investigations at a glance"
            [asOf]="readAt()"
            [source]="source()"
          />
        </div>
      } @else if (state().status === 'loading') {
        <rk-skeleton shape="kpis" [count]="6" label="Loading the investigations…" />
      }

      <rk-section
        title="Investigations"
        [count]="state().data ? total() : null"
        countNoun="investigations visible to you"
        [flush]="true"
        testId="ci-l-section"
      >
        <form
          class="ci-form ci-pad"
          (ngSubmit)="apply()"
          aria-label="Filter investigations"
          data-testid="ci-l-filters"
        >
          <label class="ci-field">
            Strategy id
            <input
              class="ci-input ci-id"
              name="sid"
              inputmode="numeric"
              [(ngModel)]="strategy"
              data-testid="ci-l-strategy"
            />
          </label>
          <label class="ci-field">
            Cause
            <select name="cause" [(ngModel)]="cause" data-testid="ci-l-cause">
              <option value="">Any cause</option>
              @for (c of causes; track c) {
                <option [value]="c">{{ causeLabel(c) }}</option>
              }
            </select>
          </label>
          <label class="ci-field">
            State
            <select name="state" [(ngModel)]="stateFilter" data-testid="ci-l-state">
              <option value="">Any state</option>
              @for (s of states; track s) {
                <option [value]="s">{{ stateLabel(s) }}</option>
              }
            </select>
          </label>
          <label class="ci-field">
            As of (UTC)
            <input
              class="ci-input"
              type="datetime-local"
              name="asof"
              [(ngModel)]="asOf"
              data-testid="ci-l-asof"
            />
          </label>
          <button type="submit" class="btn btn-sm" data-testid="ci-l-apply">Apply</button>
        </form>
        @if (problem()) {
          <p class="ci-pad m0">
            <span class="ci-problems" role="alert" data-testid="ci-l-problem">{{ problem() }}</span>
          </p>
        }
        @if (stale(); as m) {
          <div class="ci-pad">
            <p class="ci-stale" role="status" data-testid="ci-l-stale">
              <span
                ><strong>Could not refresh</strong> — {{ m }} Showing the rows read at
                {{ stamp(readAt()) }}.</span
              >
              <button type="button" class="btn btn-sm" (click)="load()">Retry</button>
            </p>
          </div>
        }

        @if (state().status === 'loading') {
          <div class="ci-pad">
            <rk-skeleton shape="table" [count]="6" label="Loading the investigations…" />
          </div>
        } @else if (state().status === 'empty') {
          <div class="ci-pad">
            <rk-state
              status="empty"
              [title]="
                filtered()
                  ? 'No investigation matches these filters'
                  : 'No investigation visible to you'
              "
              [emptyText]="emptyText"
            >
              @if (canManage) {
                <a
                  class="btn btn-sm"
                  [routerLink]="[area, 'ask']"
                  [queryParams]="askQuery()"
                  data-testid="ci-l-ask"
                  >Ask a question…</a
                >
              }
            </rk-state>
          </div>
        } @else if (status(); as st) {
          <div class="ci-pad">
            <rk-state
              [status]="st"
              [message]="state().message"
              permission="smx.read"
              why="it is the key that reads investigations"
              (retry)="load()"
            />
          </div>
        }

        @if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Investigations table">
            <table class="rk-table" data-testid="ci-l-table">
              <caption class="sr-only">
                Cross-capability investigations, newest first · times in UTC · a row opens its
                investigation
              </caption>
              <thead>
                <tr>
                  <th scope="col">Investigation</th>
                  <th scope="col">Strategy</th>
                  <th scope="col">Cause</th>
                  <th scope="col">State</th>
                  <th scope="col">Evidence</th>
                  <th scope="col">Next budget</th>
                  <th scope="col">Critic</th>
                  <th scope="col">Prior</th>
                  <th scope="col">As of (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.x.id) {
                  @let x = r.x;
                  <tr
                    class="ci-row"
                    [attr.data-testid]="'ci-l-row-' + x.id"
                    (click)="openRow($event, x.id)"
                  >
                    <th scope="row" class="w-id">
                      <a
                        [routerLink]="[area, x.id]"
                        [queryParams]="asOfLink()"
                        [attr.data-testid]="'ci-l-link-' + x.id"
                        >#{{ x.id }}</a
                      >
                      @if (x.question) {
                        <div class="sub clamp1" [attr.title]="x.question">
                          <q>{{ x.question }}</q>
                        </div>
                      }
                      @if (x.summary) {
                        <div class="sub clamp2" [attr.title]="x.summary">{{ x.summary }}</div>
                      }
                    </th>
                    <td>
                      <a
                        [routerLink]="['/strategies', x.strategyId]"
                        [attr.aria-label]="strategyLabel(x)"
                        [attr.data-testid]="'ci-l-strategy-' + x.id"
                        >{{ x.strategyName || '#' + x.strategyId }}</a
                      >
                      @if (x.strategyName) {
                        <div class="sub"
                          >#{{ x.strategyId
                          }}{{ x.strategySymbol ? ' · ' + x.strategySymbol : '' }}</div
                        >
                      }
                      <div class="sub">
                        <a
                          [routerLink]="['/strategy-intelligence/dossier/strategies', x.strategyId]"
                          [queryParams]="asOfLink()"
                          [attr.aria-label]="'Dossier of strategy #' + x.strategyId"
                          >Dossier</a
                        >
                        ·
                        <a
                          [routerLink]="[area, 'strategies', x.strategyId]"
                          [queryParams]="asOfLink()"
                          [attr.aria-label]="'Timeline of strategy #' + x.strategyId"
                          >Timeline</a
                        >
                      </div>
                    </td>
                    <td><rk-chip [state]="causeOf(x.cause)" size="sm" /></td>
                    <td><rk-chip [state]="stateOf(x.state)" size="sm" /></td>
                    <td class="num">
                      @if (r.evidence; as e) {
                        <span>{{ ofTotal(e.present, e.total) }}</span>
                      }
                      <div>
                        <rk-chip
                          [tone]="x.evidenceComplete ? 'ok' : 'warn'"
                          [label]="x.evidenceComplete ? 'complete' : 'incomplete'"
                          size="sm"
                        />
                      </div>
                    </td>
                    <td class="wrap">
                      @if (x.nextBudgetKey) {
                        <span>{{ r.budgetTitle ?? 'Selected candidate' }}</span>
                        <div class="sub"
                          ><code>{{ x.nextBudgetKey }}</code></div
                        >
                      } @else {
                        <span class="muted">Nothing deserves the budget now</span>
                      }
                    </td>
                    <td><rk-chip [state]="criticOf(x.recommendationVerdict)" size="sm" /></td>
                    <td>
                      @if (x.priorInvestigationId) {
                        <a
                          [routerLink]="[area, x.priorInvestigationId]"
                          [queryParams]="asOfLink()"
                          [attr.aria-label]="'Prior investigation #' + x.priorInvestigationId"
                          >#{{ x.priorInvestigationId }}</a
                        >
                        <div class="sub">{{
                          x.changedFromPrior ? 'conclusion changed' : 'same conclusion'
                        }}</div>
                      } @else {
                        <span class="muted">first</span>
                      }
                    </td>
                    <td class="num">
                      {{ stamp(x.asOfUtc) }}
                      <div class="sub">known {{ stamp(x.knownAtUtc) }}</div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="ci-pager" data-testid="ci-l-pager">
            <span data-testid="ci-l-page"
              >Page {{ page() }} of {{ pages() }} · {{ total() }}
              {{ total() === 1 ? 'investigation' : 'investigations' }} visible to you</span
            >
            <span class="btns">
              <label class="ci-field">
                <span class="sr-only">Rows per page</span>
                <select
                  name="size"
                  [ngModel]="size()"
                  (ngModelChange)="resize($event)"
                  data-testid="ci-l-size"
                  aria-label="Rows per page"
                >
                  @for (n of sizes; track n) {
                    <option [ngValue]="n">{{ n }} a page</option>
                  }
                </select>
              </label>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() <= 1"
                (click)="go(page() - 1)"
                data-testid="ci-l-prev"
              >
                Previous
              </button>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() >= pages()"
                (click)="go(page() + 1)"
                data-testid="ci-l-next"
              >
                Next
              </button>
            </span>
          </div>
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class CiInvestigationsPageComponent implements OnInit {
  private readonly api = inject(InvestigationApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(InvestigationActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = INVESTIGATION_AREA;
  readonly causes = CROSS_CAUSES;
  readonly states = CROSS_STATES;
  readonly sizes = SIZES;
  readonly ofTotal = ofTotal;
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly emptyText =
    'Investigations are asked by the StrategyAnalyst agent when a strategy weakens, or by a person with smx.manage from "Ask a question".';

  /** The form (edited); `applied*` is what the URL — and so the rows — say. */
  strategy = '';
  cause = '';
  stateFilter = '';
  asOf = '';
  readonly appliedStrategy = signal<number | null>(null);
  /** UX gaps 2026-12-23 back-links (`?researchInvestigationId`, `?portfolioComparisonId`): kept from the URL, no form field. */
  readonly appliedResearch = signal<number | null>(null);
  readonly appliedComparison = signal<number | null>(null);
  readonly appliedCause = signal<string | null>(null);
  readonly appliedState = signal<string | null>(null);
  readonly appliedAsOf = signal<string | null>(null);
  readonly page = signal(1);
  readonly size = signal<number>(DEFAULT_SIZE);

  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<StrategyInvestigation>>>(LOADING);
  /** A quiet refresh failed: the rows stay, with this message on a "could not refresh" bar. */
  readonly stale = signal<string | null>(null);
  /** When the rows on screen were read (the strip's as-of when not reading the past). */
  readonly readTime = signal<string | null>(null);

  readonly rows = computed<Row[]>(() =>
    (this.state().data?.data ?? []).map((x) => ({
      x,
      evidence: evidenceCount(x),
      budgetTitle: selectedBudgetTitle(x),
    })),
  );
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size())));
  readonly status = computed(() => {
    const s = viewStatus(this.state().status);
    return s === 'loading' || s === 'empty' ? null : s;
  });
  readonly filtered = computed(
    () =>
      !!(
        this.appliedStrategy() ||
        this.appliedCause() ||
        this.appliedState() ||
        this.appliedResearch() ||
        this.appliedComparison()
      ),
  );
  readonly readAt = computed(() => this.appliedAsOf() ?? this.readTime());
  readonly asOfLink = computed(() => asOfQuery(this.appliedAsOf()));
  readonly nowQuery = computed(() => ({ ...this.urlParams(), asOf: null, page: null }));
  readonly askQuery = computed(() =>
    this.appliedStrategy() ? { strategyId: this.appliedStrategy() } : {},
  );
  readonly eyebrow = computed(() => {
    const parts = ['Newest first'];
    if (this.appliedStrategy()) parts.push(`strategy #${this.appliedStrategy()}`);
    if (this.appliedResearch()) parts.push(`tied to RI investigation #${this.appliedResearch()}`);
    if (this.appliedComparison()) parts.push(`citing PI comparison #${this.appliedComparison()}`);
    if (this.appliedCause()) parts.push(causeText(this.appliedCause()));
    if (this.appliedState()) parts.push(stateState(this.appliedState()).label);
    return parts.join(' · ');
  });
  /** The engine's totals over the filtered set (null on an older engine: then only the total tile is shown). */
  readonly totals = computed<StrategyInvestigationTotals | null>(
    () =>
      (this.state().data as { totals?: StrategyInvestigationTotals | null } | null)?.totals ?? null,
  );
  readonly source = computed(() => {
    const versions = [
      ...new Set(
        this.rows()
          .map((r) => r.x.investigatorVersion)
          .filter(Boolean),
      ),
    ];
    const base = this.totals() ? 'counted by the engine over every page' : 'total from the engine';
    return `${base}${versions.length ? ' · engine ' + versions.join(', ') : ''}`;
  });

  /** A state tile's link: the current filters with that state, page reset. */
  private stateLink(state: string): Record<string, string | number | null> {
    return { ...this.urlParams(), state, page: null };
  }

  /**
   * The figures are the engine's `totals` over every investigation the filters select (engine 52637aa35), never the page.
   * `byState` is counted before the state filter (so each state tile keeps its count while one state is picked) — its
   * denominator is that set.
   */
  readonly kpis = computed<RkKpi[]>(() => {
    const t = this.totals();
    const totalTile: RkKpi = {
      label: 'Visible to you',
      value: this.total(),
      unit: 'investigations',
      caption: 'every page',
      testId: 'ci-l-kpi-total',
    };
    if (!t) return [totalTile];
    const by = (k: string) => t.byState[k] ?? 0;
    const n = Object.values(t.byState).reduce((a, b) => a + b, 0);
    const insufficient = t.byCause['InsufficientEvidence'] ?? 0;
    const causeN = Object.values(t.byCause).reduce((a, b) => a + b, 0);
    return [
      totalTile,
      {
        label: 'Evidence incomplete',
        value: ofTotal(by('EvidenceIncomplete'), n),
        caption: 'no action on these',
        tone: by('EvidenceIncomplete') ? 'warn' : undefined,
        route: this.area,
        queryParams: this.stateLink('EvidenceIncomplete'),
        testId: 'ci-l-kpi-incomplete',
      },
      {
        label: 'Actions applied',
        value: ofTotal(by('ActionsApplied'), n),
        caption: 'within authority',
        route: this.area,
        queryParams: this.stateLink('ActionsApplied'),
        testId: 'ci-l-kpi-applied',
      },
      {
        label: 'Withheld or report only',
        value: ofTotal(by('ActionsWithheld') + by('ReportOnly'), n),
        caption: 'nothing applied',
        testId: 'ci-l-kpi-withheld',
      },
      {
        label: 'Diagnosed, no action needed',
        value: ofTotal(by('Diagnosed'), n),
        caption: 'cause recorded',
        route: this.area,
        queryParams: this.stateLink('Diagnosed'),
        testId: 'ci-l-kpi-diagnosed',
      },
      {
        label: 'Insufficient evidence',
        value: ofTotal(insufficient, causeN),
        caption: 'cause: too few observations',
        route: this.area,
        queryParams: { ...this.urlParams(), cause: 'InsufficientEvidence', page: null },
        testId: 'ci-l-kpi-insufficient',
      },
    ];
  });

  ngOnInit(): void {
    const params$ =
      this.route?.queryParamMap ?? of(this.route?.snapshot?.queryParamMap ?? convertToParamMap({}));
    const sub = params$.subscribe((q) => {
      this.readParams(q);
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const live = this.activity
        .changes('investigations')
        .subscribe(() => !this.loading() && !this.appliedAsOf() && this.load(true));
      this.destroyRef.onDestroy(() => live.unsubscribe());
    }
  }

  causeOf = causeState;
  stateOf = stateState;

  /** "Strategy EURUSD Momentum (#42, EURUSD)" when the engine named it, else "Strategy #42". */
  strategyLabel(x: StrategyInvestigation): string {
    return x.strategyName
      ? `Strategy ${x.strategyName} (#${x.strategyId}${x.strategySymbol ? ', ' + x.strategySymbol : ''})`
      : `Strategy #${x.strategyId}`;
  }
  criticOf = criticState;

  causeLabel(c: string): string {
    return causeState(c).label;
  }

  stateLabel(s: string): string {
    return stateState(s).label;
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  /** The URL is the truth: every filter, the page, the size and the as-of (bad values are ignored, never guessed). */
  private readParams(q: ParamMap): void {
    const sid = positiveId(q.get('strategyId'));
    const cause = q.get('cause');
    const state = q.get('state');
    const asOf = asOfParam(q.get('asOf'));
    const page = positiveId(q.get('page')) ?? 1;
    const size = Number(q.get('size'));
    this.appliedStrategy.set(sid);
    this.appliedResearch.set(positiveId(q.get('researchInvestigationId')));
    this.appliedComparison.set(positiveId(q.get('portfolioComparisonId')));
    this.appliedCause.set(
      cause && (CROSS_CAUSES as readonly string[]).includes(cause) ? cause : null,
    );
    this.appliedState.set(
      state && (CROSS_STATES as readonly string[]).includes(state) ? state : null,
    );
    this.appliedAsOf.set(asOf);
    this.page.set(page);
    this.size.set((SIZES as readonly number[]).includes(size) ? size : DEFAULT_SIZE);
    this.strategy = sid ? String(sid) : '';
    this.cause = this.appliedCause() ?? '';
    this.stateFilter = this.appliedState() ?? '';
    this.asOf = asOfInput(asOf);
  }

  private urlParams(): Record<string, string | number | null> {
    return {
      strategyId: this.appliedStrategy(),
      cause: this.appliedCause(),
      state: this.appliedState(),
      researchInvestigationId: this.appliedResearch(),
      portfolioComparisonId: this.appliedComparison(),
      asOf: this.appliedAsOf(),
      page: this.page() > 1 ? this.page() : null,
      size: this.size() !== DEFAULT_SIZE ? this.size() : null,
    };
  }

  /** Writes the query string; the route's queryParamMap then loads. The same URL (nothing changed) just re-reads. */
  private navigate(params: Record<string, string | number | null>): void {
    this.router
      .navigate([this.area], { queryParams: params })
      .then((moved) => {
        if (!moved) {
          this.readParamsFrom(params);
          this.load();
        }
      })
      .catch(() => {
        this.readParamsFrom(params);
        this.load();
      });
  }

  private readParamsFrom(params: Record<string, string | number | null>): void {
    const m: Record<string, string> = {};
    for (const [k, v] of Object.entries(params))
      if (v !== null && v !== undefined) m[k] = String(v);
    this.readParams(convertToParamMap(m));
  }

  apply(): void {
    const sid = this.strategy.trim();
    if (sid && positiveId(sid) === null) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    if (this.asOf && !asOfIso(this.asOf)) {
      this.problem.set('"As of" is not a valid date and time.');
      return;
    }
    this.problem.set(null);
    this.navigate({
      strategyId: sid ? positiveId(sid) : null,
      cause: this.cause || null,
      state: this.stateFilter || null,
      researchInvestigationId: this.appliedResearch(),
      portfolioComparisonId: this.appliedComparison(),
      asOf: asOfIso(this.asOf),
      page: null,
      size: this.size() !== DEFAULT_SIZE ? this.size() : null,
    });
  }

  go(p: number): void {
    this.navigate({ ...this.urlParams(), page: p > 1 ? p : null });
  }

  resize(n: number): void {
    this.navigate({ ...this.urlParams(), page: null, size: n !== DEFAULT_SIZE ? n : null });
  }

  /** A click anywhere on a row opens it (a link inside the row keeps its own target). */
  openRow(ev: MouseEvent, id: number): void {
    const t = ev.target as HTMLElement | null;
    if (t?.closest('a, button, input, select, textarea')) return;
    void this.router
      .navigate([this.area, id], { queryParams: this.asOfLink() })
      .catch(() => undefined);
  }

  load(quiet = false): void {
    const keep = quiet && this.state().status === 'ready';
    if (!keep) this.state.set(LOADING);
    this.loading.set(true);
    this.api
      .investigations({
        strategyId: this.appliedStrategy(),
        cause: this.appliedCause(),
        state: this.appliedState(),
        researchInvestigationId: this.appliedResearch(),
        portfolioComparisonId: this.appliedComparison(),
        asOf: this.appliedAsOf(),
        currentPage: this.page(),
        itemCountPerPage: this.size(),
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const s = readState(
            r,
            'The engine refused the investigations.',
            'list',
            (d) => !d?.data?.length,
          );
          if (keep && s.status !== 'ready' && s.status !== 'empty') {
            this.stale.set(s.message ?? 'The engine did not answer.');
            return;
          }
          this.stale.set(null);
          this.readTime.set(new Date().toISOString());
          this.state.set(s);
        },
        error: (e) => {
          this.loading.set(false);
          const s = readFailure<PagedData<StrategyInvestigation>>(
            e,
            'Could not load the investigations.',
            'list',
          );
          if (keep) {
            this.stale.set(s.message ?? 'Could not load the investigations.');
            return;
          }
          this.state.set(s);
        },
      });
  }
}
