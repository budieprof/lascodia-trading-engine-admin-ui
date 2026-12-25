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

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  count,
  num,
  spaced,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiPagerComponent, RiRefComponent, RiStaleComponent } from '../../components/ri-kit';
import { riRoute } from '../../model/ri-links';
import { riState } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMemoryApiService } from '../../services/ri-api.service';
import {
  LINK_KINDS,
  type ResearchDependent,
  type ResearchDependents,
  type ResearchFindingSummary,
} from '../../types/ri.types';
import { countOf } from '../../types/ri-totals.types';

const PAGE = 50;
const FLAGGED = 20;

/** The engine also accepts these aliases for a kind (`ResearchMemoryDependents.TryKind`). */
const KIND_ALIASES = ['run'] as const;

/** What id each kind takes (option hint — the VALUE stays the engine's kind name). */
const KIND_ID_HINT: Record<string, string> = {
  Finding: 'finding id',
  Question: 'question id',
  Study: 'Studio study id',
  StudyRun: 'Studio run id',
  Trial: 'trial id',
  LedgerRow: 'ledger row id',
  Dataset: 'dataset id',
  Release: 'release id',
  Binding: 'binding id',
  Exposure: 'exposure row id',
  Registration: 'trial registration id',
  HoldoutEvaluation: 'holdout evaluation id',
  Backtest: 'backtest id',
  ImportCandidate: 'import candidate id',
  Quarantine: 'quarantine id',
  Computation: 'computation id',
  Feed: 'feed id',
  Indicator: 'indicator id',
  Model: 'ML model id',
  Strategy: 'strategy id',
  run: 'agent run id',
};

/** One hop of a dependency path (`feed:3 ← finding:12 → question:4`): a reference or the arrow between two. */
export interface PathPart {
  ref: string | null;
  arrow: string | null;
}

/** Splits the engine's path chain into reference hops and arrows (each hop links where the console has a page). */
export function pathParts(path: string | null | undefined): PathPart[] {
  if (!path) return [];
  return path
    .split(/\s*([←→])\s*/)
    .filter((s) => s !== '')
    .map((s) => (s === '←' || s === '→' ? { ref: null, arrow: s } : { ref: s, arrow: null }));
}

/** A KPI the engine did not count (an older engine without totals) — never counted over the page. */
const NOT_COUNTED = 'not counted by the engine';

/**
 * Dependencies (plan §10, FR-18): what depends on a feed, dataset, indicator, model, Studio run, study, backtest,
 * strategy, finding or any other linked record — `GET dependents?kind&id&maxDepth`, followed TRANSITIVELY by the engine
 * through DependsOn / DerivedFrom links (a finding's question is reported at the finding's depth), access-filtered and
 * paged. The flagged findings list is a starting point: "What depends on this" runs the same read for one finding.
 * Deep links: `?kind=Feed&id=3&maxDepth=10&page=1` (all four written back to the URL). Read only.
 */
@Component({
  selector: 'app-ri-dependencies',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiPagerComponent,
    RiRefComponent,
    RiStaleComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .idle {
        margin: 6px 0 0;
        padding: 10px 12px;
        border: 1px dashed var(--rk-hairline-strong);
        border-radius: 8px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .idle strong {
        color: var(--text-primary);
      }
      .ask {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 8px 12px;
        margin: 0;
      }
      .ask label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
        min-width: 0;
      }
      .ask select,
      .ask input {
        min-width: 0;
        max-width: 100%;
      }
      .ask .id {
        width: 9rem;
      }
      .ask .depth {
        width: 6rem;
      }
      .problem {
        margin: 6px 0 0;
        font-size: 12.5px;
        color: var(--rk-tone-warn);
      }
      .subject {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin: 0 0 8px;
        font-size: 13px;
      }
      .path {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 2px 4px;
      }
      .arrow {
        color: var(--text-tertiary);
        font-size: 12px;
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .w-path {
        min-width: 220px;
      }
      td.stmt {
        min-width: 220px;
        overflow-wrap: anywhere;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .notice {
        margin: 0 0 8px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research memory"
      title="Dependencies"
      [kpis]="kpis()"
      kpiLabel="Dependencies at a glance"
      [asOf]="readAt()"
      source="GET dependents · findings/list?flagged=true"
      testId="ri-deps-shell"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="refresh(true)" />
      </ng-container>
      <p rkLede class="lede">
        What a corrected feed, indicator, model, dataset, run or invalidated finding affects: every
        finding, question and study that depends on it, transitively. Flags are raised automatically
        — nothing waits for this view; it is for looking.
      </p>
      <app-ri-stale rkNotice [message]="refreshError()" [readAt]="readAt()" (retry)="refresh()" />

      <rk-section
        title="What depends on a record"
        [count]="result().data ? result().data!.dependents.pager.totalItemCount : null"
        countNoun="dependents"
        hint="The engine follows Depends on / Derived from links from the record, up to the depth you give; a finding's question is reported at the finding's depth. Only records visible to you are listed."
        [flush]="resultRows() > 0"
        testId="ri-deps-result"
      >
        <form rkToolbar class="ask" (submit)="$event.preventDefault(); run(1)">
          <label>
            Kind
            <select
              class="input"
              [ngModel]="kind()"
              (ngModelChange)="kind.set($event)"
              name="kind"
              data-testid="ri-deps-kind"
            >
              @for (k of kinds; track k) {
                <option [value]="k">{{ kindLabel(k) }}</option>
              }
            </select>
          </label>
          <label>
            Id ({{ idHint() }})
            <input
              class="input id"
              type="number"
              min="1"
              step="1"
              name="id"
              [ngModel]="id()"
              (ngModelChange)="id.set($event); touched.set(true)"
              data-testid="ri-deps-id"
            />
          </label>
          <label>
            Max depth (1–25 hops)
            <input
              class="input depth"
              type="number"
              min="1"
              max="25"
              step="1"
              name="depth"
              [ngModel]="depth()"
              (ngModelChange)="depth.set($event); touched.set(true)"
              data-testid="ri-deps-depth"
            />
          </label>
          <button
            type="submit"
            class="btn btn-sm btn-primary"
            [disabled]="!!problem()"
            data-testid="ri-deps-check"
          >
            Show dependents
          </button>
        </form>

        @if (shownProblem(); as pr) {
          <p class="problem" role="status" data-testid="ri-deps-problem">▲ {{ pr }}</p>
        }

        @if (result().status === 'idle') {
          <p class="idle" data-testid="ri-deps-idle">
            ◌ <strong>Pick a record to follow.</strong> Choose a kind and its id, or start from a
            flagged finding below (“What depends on this”).
          </p>
        } @else if (result().status === 'loading') {
          <rk-skeleton shape="table" [count]="5" label="Following the dependency links…" />
        } @else {
          @if (result().data; as r) {
            <p class="subject" data-testid="ri-deps-subject">
              {{ count(r.dependents.pager.totalItemCount, 'dependent record') }} of
              <app-ri-ref [kind]="r.kind" [id]="r.id" testId="ri-deps-subject-link" />
              within {{ count(r.maxDepth, 'hop') }}.
            </p>
            @if (r.truncated) {
              <p class="notice notice--warn" role="status" data-testid="ri-deps-truncated">
                <span
                  >▲ Truncated: the engine stopped following links at its node limit — more records
                  may depend on this one.</span
                >
              </p>
            }
          }
          <rk-state
            [panel]="result()"
            [title]="result().status === 'notFound' ? 'Hidden from you or does not exist' : null"
            emptyText="Nothing recorded depends on this record."
            (retry)="run(page())"
          />
          @if (result().data; as r) {
            @if (r.dependents.data.length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Dependent records table"
              >
                <table class="rk-table" data-testid="ri-deps-table">
                  <caption class="sr-only">
                    Records that depend on {{ r.kind }} {{ r.id }}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Record</th>
                      <th scope="col" class="num">Depth (hops)</th>
                      <th scope="col">Via</th>
                      <th scope="col" class="w-path">Path</th>
                      <th scope="col">Evidence</th>
                      <th scope="col">Dependency</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (d of r.dependents.data; track d.kind + d.id) {
                      <tr [attr.data-testid]="'ri-deps-row-' + d.kind + '-' + d.id">
                        <th scope="row">
                          <app-ri-ref [kind]="d.kind" [id]="d.id" />
                          <div class="sub">{{ d.title }}</div>
                        </th>
                        <td class="num">{{ d.depth }}</td>
                        <td>{{ viaText(d.via) }}</td>
                        <td>
                          <span class="path" [attr.title]="d.path">
                            @for (h of hops(d.path); track $index) {
                              @if (h.arrow) {
                                <span class="arrow" aria-hidden="true">{{ h.arrow }}</span>
                                <span class="sr-only">{{ h.arrow === '←' ? 'from' : 'to' }}</span>
                              } @else {
                                <app-ri-ref [ref]="h.ref" />
                              }
                            }
                          </span>
                          <span class="sr-only">{{ d.path }}</span>
                        </td>
                        <td>
                          @if (d.evidenceState) {
                            <rk-chip [state]="riState('evidence', d.evidenceState)" size="sm" />
                          } @else {
                            <span class="muted">not a finding</span>
                          }
                        </td>
                        <td>
                          @if (d.dependencyStatus) {
                            <rk-chip
                              [state]="riState('dependency', d.dependencyStatus)"
                              size="sm"
                            />
                          } @else {
                            <span class="muted">—</span>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <app-ri-pager
                [page]="page()"
                [size]="pageSize"
                [shown]="r.dependents.data.length"
                [total]="r.dependents.pager.totalItemCount"
                label="Dependent records pages"
                testId="ri-deps-pager"
                (go)="run($event)"
              />
            }
          }
        }
      </rk-section>

      <rk-section
        title="Flagged findings"
        [count]="flagged().data ? flagged().data!.pager.totalItemCount : null"
        countNoun="flagged findings"
        [hint]="flaggedHint()"
        [flush]="flaggedTotal() > 0"
        [tone]="flaggedTotal() > 0 ? 'warn' : null"
        testId="ri-deps-flagged-section"
      >
        @if (flagged().status === 'loading') {
          <rk-skeleton shape="table" [count]="4" label="Reading the flagged findings…" />
        }
        <rk-state
          [panel]="flagged()"
          emptyText="No finding is flagged. A data correction, quarantine or upstream invalidation flags one on its own."
          (retry)="loadFlagged()"
        />
        @if (flagged().data?.data; as rows) {
          @if (rows.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Flagged findings table"
            >
              <table class="rk-table" data-testid="ri-deps-flagged">
                <caption class="sr-only"> Flagged findings, newest first </caption>
                <thead>
                  <tr>
                    <th scope="col">Finding</th>
                    <th scope="col">Statement</th>
                    <th scope="col">Evidence</th>
                    <th scope="col">Question</th>
                    <th scope="col" class="num">Numbers (verified · suppressed)</th>
                    <th scope="col">Recorded (UTC)</th>
                    <th scope="col"><span class="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (f of rows; track f.id) {
                    <tr [attr.data-testid]="'ri-deps-flagged-' + f.id">
                      <th scope="row">
                        <a [routerLink]="findingRoute(f.id)">Finding #{{ f.id }}</a>
                        <div class="sub">
                          v{{ f.version }}{{ f.isCurrent ? ' · current' : ' · earlier version' }}
                        </div>
                      </th>
                      <td class="stmt">{{ f.statement }}</td>
                      <td><rk-chip [state]="riState('evidence', f.evidenceState)" size="sm" /></td>
                      <td><app-ri-ref kind="question" [id]="f.questionId" /></td>
                      <td class="num">
                        {{ num(f.verifiedNumbers) }} · {{ num(f.suppressedNumbers) }}
                      </td>
                      <td>{{ stamp(f.createdAtUtc) }}</td>
                      <td>
                        <button
                          type="button"
                          class="btn btn-sm"
                          [attr.data-testid]="'ri-deps-of-' + f.id"
                          (click)="dependentsOf('Finding', f.id)"
                        >
                          What depends on this
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class RiDependenciesPageComponent implements OnInit {
  private readonly api = inject(RiMemoryApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly kinds: readonly string[] = [...LINK_KINDS, ...KIND_ALIASES];
  readonly flaggedSize = FLAGGED;
  readonly pageSize = PAGE;
  readonly riState = riState;
  readonly count = count;
  readonly num = num;
  readonly kind = signal<string>('Feed');
  readonly id = signal<number | null>(null);
  readonly depth = signal<number>(10);
  readonly page = signal(1);
  /** The person typed into the form: only then is a form problem worded (never a warning on first paint). */
  readonly touched = signal(false);
  readonly result = signal<PanelState<ResearchDependents>>(IDLE);
  readonly flagged = signal<PanelState<PagedData<ResearchFindingSummary>>>(IDLE);
  readonly readAt = signal<string | null | undefined>(undefined);
  /** A quiet refresh (push / Refresh) failed: the rows stay, this says so. */
  readonly refreshError = signal<string | null>(null);
  /** Reads in flight (quiet ones included) — drives the refresh button. */
  readonly inFlight = signal(0);
  readonly loading = computed(() => this.inFlight() > 0);
  readonly resultRows = computed(() => this.result().data?.dependents.data.length ?? 0);
  readonly flaggedTotal = computed(() => this.flagged().data?.pager.totalItemCount ?? 0);
  readonly pages = computed(() => {
    const total = this.result().data?.dependents.pager.totalItemCount ?? 0;
    return Math.max(1, Math.ceil(total / PAGE));
  });
  readonly problem = computed(() => {
    const id = Number(this.id());
    if (!Number.isInteger(id) || id <= 0) return 'Give the record id (a whole number).';
    const d = Number(this.depth());
    if (!Number.isInteger(d) || d < 1 || d > 25) return 'Max depth must be 1–25.';
    return null;
  });
  /** The problem as shown: only after something was typed (the button is disabled either way). */
  readonly shownProblem = computed(() => (this.touched() ? this.problem() : null));
  readonly idHint = computed(() => KIND_ID_HINT[this.kind()] ?? 'record id');

  readonly flaggedHint = computed(() => {
    const p = this.flagged().data;
    const base =
      'Findings a data correction, quarantine or upstream invalidation has flagged — why is on each finding’s page.';
    if (!p) return base;
    return p.data.length < p.pager.totalItemCount
      ? `${base} The newest ${p.data.length} of ${p.pager.totalItemCount} are shown.`
      : base;
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const out: RkKpi[] = [];
    const r = this.result().data;
    if (r) {
      // Engine gaps/ri: per-kind counts, flagged findings and the deepest hop over EVERY dependent found, never the page.
      const t = r.totals ?? null;
      const by = (k: string) => (t ? countOf(t.byKind, k) : null);
      const all = `of ${r.kind} #${r.id}, every page`;
      out.push(
        {
          label: 'Dependents',
          value: r.dependents.pager.totalItemCount,
          caption: `of ${r.kind} #${r.id} within ${count(r.maxDepth, 'hop')}`,
          testId: 'ri-deps-kpi-total',
        },
        {
          label: 'Findings',
          value: by('finding'),
          caption: t ? `${num(t.flaggedFindings)} flagged · ${all}` : NOT_COUNTED,
          testId: 'ri-deps-kpi-findings',
        },
        {
          label: 'Questions',
          value: by('question'),
          caption: t ? all : NOT_COUNTED,
          testId: 'ri-deps-kpi-questions',
        },
        {
          label: 'Studies',
          value: by('study'),
          caption: t ? all : NOT_COUNTED,
          testId: 'ri-deps-kpi-studies',
        },
        {
          label: 'Deepest hop',
          value: t && t.total ? t.deepestHop : null,
          unit: t && t.total ? (t.deepestHop === 1 ? 'hop' : 'hops') : undefined,
          caption: t ? `limit ${r.maxDepth}` : NOT_COUNTED,
          testId: 'ri-deps-kpi-depth',
        },
        {
          label: 'Truncated',
          value: r.truncated ? 'Yes' : 'No',
          caption: r.truncated ? 'node limit reached — more may depend' : 'every link followed',
          tone: r.truncated ? 'warn' : undefined,
        },
      );
    }
    const f = this.flagged().data;
    out.push({
      label: 'Flagged findings',
      value: f ? f.pager.totalItemCount : null,
      caption: f ? 'current versions, in total' : 'not read yet',
      tone: f && f.pager.totalItemCount > 0 ? 'warn' : undefined,
    });
    return out;
  });

  kindLabel(k: string): string {
    if (k === 'run') return 'Agent run (alias “run”)';
    return spaced(k);
  }

  viaText(via: string): string {
    return /^[A-Z][A-Za-z]+$/.test(via) ? riState('linkRelation', via).label : via;
  }

  hops(path: string): PathPart[] {
    return pathParts(path);
  }

  findingRoute(id: number) {
    return riRoute('finding', id);
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  target(d: ResearchDependent) {
    return riRoute(d.kind, d.id);
  }

  ngOnInit(): void {
    const q = this.route.snapshot.queryParams;
    const k = readStr(q, 'kind');
    const id = readInt(q, 'id');
    const depth = readInt(q, 'maxDepth');
    const page = readInt(q, 'page', 1) ?? 1;
    if (k) this.kind.set(k);
    if (id) this.id.set(id);
    if (depth) this.depth.set(depth);
    this.loadFlagged();
    if (!this.problem() && k) this.run(page, false);
    if (this.activity) {
      const sub = this.activity.changes('findings').subscribe(() => this.refresh(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  refresh(quiet = false): void {
    this.refreshError.set(null);
    this.loadFlagged(quiet);
    if (this.result().data) this.run(this.page(), false, quiet);
  }

  dependentsOf(kind: string, id: number): void {
    this.kind.set(kind);
    this.id.set(id);
    this.run(1);
  }

  run(page: number, navigate = true, quiet = false): void {
    if (this.problem()) return;
    this.page.set(page);
    const kind = this.kind();
    const id = Number(this.id());
    const maxDepth = Number(this.depth());
    if (navigate) writeQuery(this.router, this.route, { kind, id, maxDepth, page });
    if (!quiet || !this.result().data) this.result.set(LOADING);
    this.inFlight.update((n) => n + 1);
    this.api
      .dependents({ kind, id, maxDepth, currentPage: page, itemCountPerPage: PAGE })
      .subscribe({
        next: (r) => {
          this.inFlight.update((n) => n - 1);
          const s = envelopeState(
            r,
            'The dependents could not be read.',
            (d) => !d.dependents?.data?.length,
          );
          // An empty answer still carries the subject: keep it so the page says what was asked.
          if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.result().data) {
            this.refreshError.set(s.message ?? 'The dependents could not be read.');
            return;
          }
          this.result.set(s);
          this.readAt.set(new Date().toISOString());
        },
        error: (e: unknown) => {
          this.inFlight.update((n) => n - 1);
          if (quiet && this.result().data) {
            this.refreshError.set(
              failureState(e, 'The dependents could not be read.').message ?? null,
            );
            return;
          }
          this.result.set(failureState(e, 'The dependents could not be read.'));
        },
      });
  }

  loadFlagged(quiet = false): void {
    if (!quiet || !this.flagged().data) this.flagged.set(LOADING);
    this.inFlight.update((n) => n + 1);
    this.api.findings({ flagged: true, currentPage: 1, itemCountPerPage: FLAGGED }).subscribe({
      next: (r) => {
        this.inFlight.update((n) => n - 1);
        const s = envelopeState(r, 'Flagged findings could not be read.', (d) => !d.data?.length);
        if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.flagged().data) {
          this.refreshError.set(s.message ?? 'Flagged findings could not be read.');
          return;
        }
        this.flagged.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        this.inFlight.update((n) => n - 1);
        if (quiet && this.flagged().data) {
          this.refreshError.set(
            failureState(e, 'Flagged findings could not be read.').message ?? null,
          );
          return;
        }
        this.flagged.set(failureState(e, 'Flagged findings could not be read.'));
      },
    });
  }
}
