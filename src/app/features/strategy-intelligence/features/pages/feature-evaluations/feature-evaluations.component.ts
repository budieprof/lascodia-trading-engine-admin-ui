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
  num,
  utcStamp,
  type RkFact,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  FC_AREA,
  baselineOf,
  evaluationResultOf,
  evaluationStatusState,
  evaluationVerdictState,
  pooledDeltaText,
  windowsImprovedText,
} from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService, type FeatureEvaluationPage } from '../../services/feature-api.service';
import { FeatureStatusStore } from '../../services/feature-status.store';
import { FEATURE_EVALUATION_STATUSES, type FeatureEvaluation } from '../../types/feature.types';

const PAGE = 50;

interface EvaluationRow {
  e: FeatureEvaluation;
  pooled: string;
  improved: string;
  decisions: string;
  baseline: string;
}

/**
 * Add/remove evaluations (`evaluations/list`): which tests ran, and which features actually add value. Each candidate is
 * fitted without and with the feature on identical, purged, time-ordered windows of a Studio revision's development data
 * (holdout never loaded). Every row shows its result — pooled Brier Δ with its 95 % interval, windows improved "k of n",
 * decisions changed, trials charged — and links its candidate and Studio revision. A refused evaluation (a diagnostic
 * candidate) keeps the engine's reason; "forecast only" is its own outcome. The feature key, status and page live in
 * the URL (the status page links `?status=Queued`). Evaluations of a private study are not listed for anyone who
 * cannot open it.
 */
@Component({
  selector: 'app-feature-evaluations',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkChipComponent,
    RkStateComponent,
    RkSkeletonComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss'],
  styles: [
    `
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 8px 10px;
        min-width: 0;
      }
      .filters label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11.5px;
        color: var(--text-secondary);
        min-width: 0;
      }
      .rk-table-wrap {
        overflow: auto;
        max-height: 70vh;
      }
      .rk-table-wrap:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: -2px;
      }
      .rk-table td,
      .rk-table th {
        white-space: nowrap;
        vertical-align: top;
      }
      .rk-table td.status {
        white-space: normal;
        min-width: 140px;
        max-width: 320px;
      }
      .refusal {
        display: block;
        margin-top: 2px;
        font-size: 11.5px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .muted {
        color: var(--text-secondary);
      }
      a:not(.btn):not(.rk-chip) {
        color: var(--accent);
        /* Links in text look like links (WCAG 1.4.1): a quiet underline, firmer on hover. */
        text-decoration: underline;
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
      }
      a:not(.btn):not(.rk-chip):hover {
        text-decoration-color: currentColor;
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 3px;
      }
      .tally {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 12px;
        margin: 0;
        padding: 8px 14px;
        font-size: 12px;
        list-style: none;
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 12px;
        padding: 8px 14px;
        border-top: 1px solid var(--rk-hairline, var(--border));
        font-size: 12px;
      }
      .stale {
        margin: 0;
        padding: 6px 14px;
        font-size: 12px;
        background: color-mix(in srgb, var(--rk-tone-warn) 6%, transparent);
      }
      .sk {
        padding: 12px 14px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="SMX · Feature catalogue"
      title="Add/remove evaluations"
      lede="Which tests ran, and which features add value: each fits the baseline without and with the feature on identical windows of a Studio revision's development data — the holdout is never loaded."
      [facts]="facts()"
      testId="fc-evs-shell"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load(state().status === 'ready')" />
      </ng-container>

      <rk-section
        title="Evaluations"
        [count]="state().data ? total() : null"
        countNoun="evaluations"
        [flush]="true"
        hint="Brier Δ = with − without: negative means the feature improves the forecasts (lower Brier is better)."
      >
        <form rkToolbar class="filters" (ngSubmit)="apply()" aria-label="Filter evaluations">
          <label>
            Feature key
            <input
              class="input"
              name="key"
              maxlength="300"
              [(ngModel)]="featureKey"
              data-testid="fc-evs-key"
            />
          </label>
          <label>
            Status
            <select class="input" name="status" [(ngModel)]="status" data-testid="fc-evs-status">
              <option value="">Any</option>
              @for (s of statuses; track s) {
                <option [value]="s">{{ s }}</option>
              }
            </select>
          </label>
          <button type="submit" class="btn btn-sm" data-testid="fc-evs-apply">Apply</button>
        </form>

        @if (tally(); as t) {
          <ul
            class="tally"
            aria-label="Evaluations by status (engine totals over the whole filter)"
            data-testid="fc-evs-tally"
          >
            @for (x of t; track x.status) {
              <li [attr.data-testid]="'fc-evs-tally-' + x.status">
                <button
                  type="button"
                  class="btn btn-sm"
                  [attr.aria-pressed]="status === x.status"
                  (click)="pick(x.status)"
                >
                  {{ x.status }}
                </button>
                <b>{{ num(x.count) }}</b>
              </li>
            }
          </ul>
        }

        @if (refreshError(); as e) {
          <p class="stale" role="status" data-testid="fc-evs-stale">
            Could not refresh — the rows below are from the last answer. {{ e }}
            <button type="button" class="btn btn-sm" (click)="load(true)">Retry</button>
          </p>
        }

        @if (state().status === 'loading') {
          <div class="sk"
            ><rk-skeleton shape="table" [count]="6" label="Loading evaluations…"
          /></div>
        } @else if (state().status !== 'ready') {
          <div class="sk">
            <rk-state
              [panel]="state()"
              permission="smx.read"
              why="evaluations are an smx.read view"
              emptyText="No evaluation for this filter. An evaluation is queued from a feature's page (smx.manage), or by the catalogue itself for an untested declared predictor."
              (retry)="load()"
            />
          </div>
        }

        @if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Evaluations table">
            <table class="rk-table" data-testid="fc-evs-table">
              <caption class="sr-only">
                Add/remove evaluations, newest first, with their result
              </caption>
              <thead>
                <tr>
                  <th scope="col">Evaluation</th>
                  <th scope="col">Direction</th>
                  <th scope="col">Candidate</th>
                  <th scope="col">Status</th>
                  <th scope="col">Verdict</th>
                  <th scope="col" class="num">Pooled Brier Δ [95 % CI]</th>
                  <th scope="col" class="num">Windows improved</th>
                  <th scope="col" class="num">Decisions changed</th>
                  <th scope="col" class="num">Trials</th>
                  <th scope="col">Study revision</th>
                  <th scope="col">Market</th>
                  <th scope="col" class="num">Horizon (bars)</th>
                  <th scope="col">Baseline</th>
                  <th scope="col">Requested (UTC)</th>
                  <th scope="col">Completed (UTC)</th>
                  <th scope="col">Requested by</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.e.id) {
                  <tr [attr.data-testid]="'fc-evs-row-' + r.e.id">
                    <td>
                      <a
                        [routerLink]="[area, 'evaluations', r.e.id]"
                        [attr.data-testid]="'fc-evs-link-' + r.e.id"
                        >#{{ r.e.id }}</a
                      >
                    </td>
                    <td>{{ r.e.direction }}</td>
                    <td>
                      <a [routerLink]="[area, 'entries', r.e.candidateEntryId]"
                        ><code>{{ r.e.candidateFeatureKey }}</code></a
                      >
                    </td>
                    <td class="status">
                      <rk-chip [state]="status$(r.e.status)" size="sm" />
                      @if (r.e.refusalReason) {
                        <span class="refusal">{{ r.e.refusalReason }}</span>
                      }
                    </td>
                    <td><rk-chip [state]="verdict$(r.e.verdict)" size="sm" /></td>
                    <td class="num">{{ r.pooled }}</td>
                    <td class="num">{{ r.improved }}</td>
                    <td class="num">{{ r.decisions }}</td>
                    <td class="num">{{ num(r.e.trials) }}</td>
                    <td>
                      <a
                        [routerLink]="['/research-studio', r.e.researchStudyId]"
                        [queryParams]="{ tab: 'history', revision: r.e.researchStudyRevisionId }"
                        [attr.data-testid]="'fc-evs-revision-' + r.e.id"
                        >Study #{{ r.e.researchStudyId }} · revision #{{
                          r.e.researchStudyRevisionId
                        }}</a
                      >
                    </td>
                    <td>{{ r.e.symbol }} {{ r.e.timeframe }}</td>
                    <td class="num">{{ num(r.e.horizonBars) }}</td>
                    <td>{{ r.baseline }}</td>
                    <td class="num">{{ stamp(r.e.requestedAtUtc) }}</td>
                    <td class="num">
                      {{ r.e.completedAtUtc ? stamp(r.e.completedAtUtc) : 'not yet' }}
                    </td>
                    <td>{{ r.e.requestedBy }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
            >
              Previous
            </button>
            <span data-testid="fc-evs-total"
              >{{ num(total()) }} evaluations · page {{ page() }} of {{ pages() }}</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
            >
              Next
            </button>
          </div>
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class FeatureEvaluationsPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly statusStore = inject(FeatureStatusStore, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = FC_AREA;
  readonly num = num;
  readonly statuses = FEATURE_EVALUATION_STATUSES;
  featureKey = '';
  status = '';
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly refreshError = signal<string | null>(null);
  readonly state = signal<PanelState<FeatureEvaluationPage>>(LOADING);
  readonly rows = computed<EvaluationRow[]>(() =>
    (this.state().data?.data ?? []).map((e) => {
      const r = evaluationResultOf(e);
      const done = !!r && (!!r.delta || e.status === 'Completed');
      const base = baselineOf(e);
      return {
        e,
        pooled: pooledDeltaText(r?.delta ?? null),
        improved: windowsImprovedText(r?.delta ?? null),
        decisions: done ? num(r!.decisionsChanged) : '—',
        baseline: base.length ? base.join(', ') : 'first feature set',
      };
    }),
  );
  /** The engine's pager total (never the rows on screen). */
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? 0);
  /** Per-status counts from the engine's totals (counted before the status filter, over every other one); null = not sent. */
  readonly tally = computed(() => {
    const t = this.state().data?.totals;
    if (!t?.byStatus) return null;
    return FEATURE_EVALUATION_STATUSES.map((status) => ({
      status,
      count: t.byStatus[status] ?? 0,
    }));
  });
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));
  /** The engine's own count (status read), never derived from the rows. */
  readonly facts = computed<RkFact[]>(() => {
    const out: RkFact[] = [];
    const t = this.state().data?.totals;
    if (t?.byVerdict) {
      out.push({
        label: 'Adds value',
        value: num(t.byVerdict['AddsValue'] ?? 0),
        aside: 'engine total, this filter',
      });
      out.push({
        label: 'Forecast only',
        value: num(t.byVerdict['ForecastOnly'] ?? 0),
        aside: 'engine total, this filter',
      });
      out.push({
        label: 'No incremental value',
        value: num(t.byVerdict['NoIncrementalValue'] ?? 0),
        aside: 'engine total, this filter',
      });
    }
    const s = this.statusStore?.status();
    if (s)
      out.push({
        label: 'Queued or running',
        value: num(s.evaluationsQueued),
        aside: 'engine count',
      });
    return out;
  });

  ngOnInit(): void {
    const q = this.route?.snapshot?.queryParamMap;
    this.featureKey = (q?.get('featureKey') ?? '').slice(0, 300);
    const st = q?.get('status');
    if (st && (FEATURE_EVALUATION_STATUSES as readonly string[]).includes(st)) this.status = st;
    const p = Number(q?.get('page'));
    if (Number.isInteger(p) && p > 1) this.page.set(p);
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  status$(s: string) {
    return evaluationStatusState(s);
  }
  verdict$(v: string) {
    return evaluationVerdictState(v);
  }
  stamp(iso: string): string {
    return utcStamp(iso).replace(' UTC', '');
  }

  /** A status chip: the same as picking it in the filter. */
  pick(status: string): void {
    this.status = status;
    this.apply();
  }

  apply(): void {
    this.page.set(1);
    this.writeUrl();
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.writeUrl();
    this.load();
  }

  private writeUrl(): void {
    void this.router
      .navigate([], {
        replaceUrl: true,
        queryParams: {
          featureKey: this.featureKey.trim() || null,
          status: this.status || null,
          page: this.page() > 1 ? this.page() : null,
        },
      })
      .catch(() => undefined);
  }

  load(quiet = false): void {
    const had = this.state().status === 'ready';
    this.loading.set(true);
    if (!quiet || !had) this.state.set(LOADING);
    this.api
      .evaluations({
        featureKey: this.featureKey.trim() || null,
        status: this.status || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const next = envelopeState(r, 'The engine refused the filter.', (d) => !d?.data?.length);
          if (quiet && had && next.status !== 'ready' && next.status !== 'empty') {
            this.refreshError.set(next.message);
            return;
          }
          this.refreshError.set(null);
          this.state.set(next);
        },
        error: (e) => {
          this.loading.set(false);
          const next = failureState<FeatureEvaluationPage>(e, 'Could not load the evaluations.');
          if (quiet && had) {
            this.refreshError.set(next.message);
            return;
          }
          this.state.set(next);
        },
      });
  }
}
