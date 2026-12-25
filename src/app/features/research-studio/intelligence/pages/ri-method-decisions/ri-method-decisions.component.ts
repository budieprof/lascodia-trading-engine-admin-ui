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
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  utcStamp,
  type RkCrumb,
  type RkKpi,
} from '@shared/components/research-kit';
import { LOADING, envelopeState, failureState, type PanelState } from '../../../model/panel-state';

import { RiPagerComponent, RiRefComponent, RiStaleComponent } from '../../components/ri-kit';
import { INTEL, riTrail } from '../../model/ri-links';
import { num, pct, words } from '../../model/ri-method';
import { riState } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { newest } from '../../model/ri-view-stops';
import { countOf, type MethodDecisionTotals, type RiPage } from '../../types/ri-totals.types';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import { METHOD_DECISION_KINDS, type ResearchMethodDecision } from '../../types/ri-method.types';

const PAGE = 50;

/**
 * RI-11 decision population (FR-32 L1, `GET method-learning/decisions/list`, intel.read): every funding / method decision
 * the Director recorded BEFORE the work ran — kind, live or shadow, policy and arm (with its logged assignment
 * probability), family / market / method, rank of the candidates, the three forecasts with their horizon and due date,
 * when it was recorded and whether its content digest verifies. Filters and the page are in the URL (`?investigationId`,
 * `?comparisonId`, `?familyKey` — the scorecard's family links land here). Records of hidden investigations are removed
 * by the engine before the count. Read only.
 */
@Component({
  selector: 'app-ri-method-decisions',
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
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 6px 10px;
      }
      .filters label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11px;
        color: var(--text-secondary);
        min-width: 0;
      }
      .filters .input {
        width: auto;
        max-width: 100%;
      }
      .cell-sub {
        display: block;
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Method learning · Decision population"
      title="Recorded decisions"
      [trail]="trail"
      [kpis]="kpis()"
      kpiLabel="Decision population at a glance"
      [asOf]="readAt()"
      [source]="source()"
      testId="ri-mld-page"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load(!!state().data)" />
      </ng-container>
      <p rkLede class="lede">
        Every funding / method decision is recorded with its three forecasts before the work runs;
        follow-ups and scores arrive later. Read only — the Director decides on its own.
      </p>
      <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />

      <rk-section
        title="Decisions"
        [count]="total()"
        countNoun="decisions visible to you"
        hint="Newest first. Probabilities are the Director's forecasts as recorded."
        [flush]="rows().length > 0"
      >
        <form rkToolbar class="filters" (ngSubmit)="apply()" aria-label="Filter decisions">
          <label>
            Investigation id
            <input
              class="input"
              name="inv"
              size="7"
              inputmode="numeric"
              [(ngModel)]="investigation"
              data-testid="ri-mld-investigation"
            />
          </label>
          <label>
            Kind
            <select class="input" name="kind" [(ngModel)]="kind" data-testid="ri-mld-kind">
              <option value="">Any</option>
              @for (k of kinds; track k) {
                <option [value]="k">{{ chip('methodDecision', k).label }}</option>
              }
            </select>
          </label>
          <label>
            Role
            <select class="input" name="role" [(ngModel)]="role" data-testid="ri-mld-role">
              <option value="">Live and shadow</option>
              <option value="Live">Live</option>
              <option value="Shadow">Shadow</option>
            </select>
          </label>
          <label>
            Family
            <input
              class="input"
              name="family"
              size="14"
              [(ngModel)]="family"
              data-testid="ri-mld-family"
            />
          </label>
          <label>
            Comparison id
            <input
              class="input"
              name="cmp"
              size="7"
              inputmode="numeric"
              [(ngModel)]="comparison"
              data-testid="ri-mld-comparison"
            />
          </label>
          <button type="submit" class="btn btn-sm">Apply</button>
          @if (problem()) {
            <span class="small bad" role="alert">{{ problem() }}</span>
          }
        </form>

        @if (state().status === 'loading') {
          <rk-skeleton shape="table" [count]="8" label="Loading the decisions…" />
        } @else if (!rows().length) {
          <rk-state
            [panel]="state()"
            (retry)="load()"
            emptyText="No decision recorded. The Director records one every time it funds, defers or chooses a method."
          />
        } @else {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Recorded decisions table"
          >
            <table class="rk-table" data-testid="ri-mld-table">
              <caption class="sr-only"> Recorded decisions, newest first </caption>
              <thead>
                <tr>
                  <th scope="col">Decision</th>
                  <th scope="col">Role</th>
                  <th scope="col">Policy · arm</th>
                  <th scope="col">Family · market · method</th>
                  <th scope="col" class="num">Rank</th>
                  <th scope="col" class="num">Change</th>
                  <th scope="col" class="num">Resolve</th>
                  <th scope="col" class="num">Durable</th>
                  <th scope="col">Due (UTC)</th>
                  <th scope="col">Recorded (UTC)</th>
                  <th scope="col">Related</th>
                  <th scope="col">Digest</th>
                </tr>
              </thead>
              <tbody>
                @for (d of rows(); track d.id) {
                  <tr [attr.data-testid]="'ri-mld-row-' + d.id">
                    <th scope="row">
                      <a [routerLink]="[intel, 'method', 'decisions', d.id]"
                        >#{{ d.id }} {{ chip('methodDecision', d.kind).label }}</a
                      >
                      @if (d.exploration) {
                        <span class="cell-sub"
                          ><rk-chip tone="info" label="exploration" size="sm"
                        /></span>
                      }
                    </th>
                    <td>
                      <rk-chip
                        [tone]="d.role === 'Live' ? 'ok' : 'neutral'"
                        [label]="d.role"
                        size="sm"
                      />
                    </td>
                    <td>
                      <code>{{ d.policyKey }}</code>
                      @if (d.arm) {
                        <span class="cell-sub"
                          >{{ d.arm }} · p {{ pct(d.assignmentProbability) }}</span
                        >
                      }
                    </td>
                    <td>
                      {{ d.familyKey }}
                      <span class="cell-sub">{{ d.market }} · {{ d.method ?? 'no method' }}</span>
                    </td>
                    <td class="num">
                      @if (d.rank !== null) {
                        {{ d.rank }} of {{ d.candidateCount ?? '—' }}
                      } @else {
                        <span class="muted">—</span>
                      }
                      @if (d.score !== null) {
                        <span class="cell-sub">score {{ num(d.score, 3) }}</span>
                      }
                    </td>
                    <td class="num">{{ pct(d.predictedChangeProbability) }}</td>
                    <td class="num">{{ pct(d.predictedResolutionProbability) }}</td>
                    <td class="num">{{ pct(d.predictedDurabilityProbability) }}</td>
                    <td class="num">
                      {{ stamp(d.forecastDueAtUtc) }}
                      <span class="cell-sub">horizon {{ d.horizonDays }} d</span>
                    </td>
                    <td class="num">{{ stamp(d.recordedAtUtc) }}</td>
                    <td>
                      <div class="chips">
                        @if (d.investigationId) {
                          <app-ri-ref kind="investigation" [id]="d.investigationId" />
                        }
                        @if (d.questionId) {
                          <app-ri-ref kind="question" [id]="d.questionId" />
                        }
                        @if (d.comparisonId) {
                          <app-ri-ref kind="comparison" [id]="d.comparisonId" />
                        }
                      </div>
                    </td>
                    <td>
                      <rk-chip
                        [tone]="d.digestValid ? 'ok' : 'bad'"
                        [label]="d.digestValid ? 'valid' : 'INVALID'"
                        size="sm"
                      />
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        <div rkFooter>
          @if (rows().length) {
            <app-ri-pager
              [page]="page()"
              [size]="size"
              [shown]="rows().length"
              [total]="total()"
              [busy]="loading()"
              label="Decision pages"
              testId="ri-mld-pager"
              (go)="go($event)"
            />
          }
        </div>
      </rk-section>
    </rk-page-shell>
  `,
})
export class RiMethodDecisionsPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly kinds = METHOD_DECISION_KINDS;
  readonly words = words;
  readonly pct = pct;
  readonly num = num;
  readonly chip = riState;
  readonly size = PAGE;
  readonly trail: RkCrumb[] = riTrail(
    [{ kind: 'Method learning', label: 'Method learning', route: [INTEL, 'method'] }],
    { kind: 'Decisions', label: 'Decision population' },
  );
  investigation = '';
  kind = '';
  role = '';
  family = '';
  comparison = '';
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly state =
    signal<PanelState<RiPage<ResearchMethodDecision, MethodDecisionTotals>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? null);

  /** KPIs over EVERY decision that matches the filters — the engine's totals (gaps/ri), never the rows shown. */
  readonly kpis = computed<RkKpi[]>(() => {
    if (!this.state().data) return [];
    const t = this.state().data?.totals ?? null;
    const over = t ? 'visible to you, all pages' : 'not counted by the engine';
    return [
      { label: 'Decisions', value: this.total(), caption: 'visible to you, all pages' },
      { label: 'Live', value: t ? countOf(t.byRole, 'Live') : null, caption: over },
      { label: 'Shadow', value: t ? countOf(t.byRole, 'Shadow') : null, caption: over },
      { label: 'Exploration', value: t ? t.exploration : null, caption: over },
      {
        label: 'Digest invalid',
        value: t ? t.digestInvalid : null,
        caption: t ? 'recomputed by the engine for every record' : over,
        tone: t?.digestInvalid ? 'bad' : undefined,
      },
    ];
  });

  readonly source = computed(() => {
    const last = newest(this.rows().map((r) => r.recordedAtUtc));
    return last ? `engine decision records · newest ${utcStamp(last)}` : 'engine decision records';
  });

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParams ?? {};
    const inv = readInt(q, 'investigationId');
    if (inv) this.investigation = String(inv);
    const cmp = readInt(q, 'comparisonId');
    if (cmp) this.comparison = String(cmp);
    this.family = readStr(q, 'familyKey');
    this.kind = readStr(q, 'kind');
    this.role = readStr(q, 'role');
    this.page.set(readInt(q, 'page', 1) ?? 1);
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('method')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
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
    const id = (s: string) => s.trim();
    for (const [v, label] of [
      [id(this.investigation), 'investigation'],
      [id(this.comparison), 'comparison'],
    ] as const)
      if (v && !/^[1-9]\d*$/.test(v)) {
        this.problem.set(`The ${label} id is a positive whole number.`);
        return;
      }
    this.problem.set(null);
    if (this.router && this.route) {
      writeQuery(this.router, this.route, {
        investigationId: id(this.investigation) || null,
        comparisonId: id(this.comparison) || null,
        familyKey: id(this.family) || null,
        kind: this.kind || null,
        role: this.role || null,
        page: this.page() > 1 ? this.page() : null,
      });
    }
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api
      .decisions({
        investigationId: id(this.investigation) ? Number(id(this.investigation)) : null,
        kind: this.kind || null,
        role: this.role || null,
        familyKey: id(this.family) || null,
        comparisonId: id(this.comparison) ? Number(id(this.comparison)) : null,
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const s = envelopeState(r, 'The engine refused the decisions.', (d) => !d?.data?.length);
          if (quiet && this.state().data && s.status !== 'ready' && s.status !== 'empty') {
            this.refreshError.set(s.message ?? 'The engine refused the decisions.');
            return;
          }
          this.refreshError.set(null);
          this.state.set(s);
          this.readAt.set(s.data?.totals?.computedAtUtc ?? null);
        },
        error: (e) => {
          this.loading.set(false);
          const s = failureState<RiPage<ResearchMethodDecision, MethodDecisionTotals>>(
            e,
            'Could not load the decisions.',
          );
          if (quiet && this.state().data) {
            this.refreshError.set(s.message);
            return;
          }
          this.state.set(s);
        },
      });
  }
}
