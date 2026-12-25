import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkMiniChartComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  ofTotal,
  rkStyleChart,
  utcStamp,
  type RkChartTable,
  type RkCrumb,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  FC_AREA,
  TRADING_CLAIM_TEXT,
  VERDICT_LABEL,
  VERDICT_TEXT,
  baselineOf,
  brierDeltaText,
  brierText,
  brierWindowsChart,
  evaluationResultOf,
  evaluationStatusState,
  evaluationVerdictState,
  pooledDeltaText,
  windowsImprovedText,
} from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import type { FeatureEvaluation } from '../../types/feature.types';

/**
 * One add/remove evaluation (`evaluations/{id}`): did adding / removing this feature improve the forecasts AND change
 * decisions, window by window? The verdict and its reason ("forecast only" — forecasts improve, no decision changes at
 * the study's registered threshold, so the trading claim stays unresolved — is its own outcome); the pooled Brier delta
 * (with − without; lower Brier is better) with its moving-block 95 % interval and the mean per-window delta; Brier by
 * window as a chart with its table; and EVERY window — fit and test ranges, rows, Brier / log loss / AUC without and
 * with (an undefined metric is "—", never 0) and the decision comparison. A refused evaluation shows the engine's reason.
 */
@Component({
  selector: 'app-feature-evaluation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkFactGridComponent,
    RkChipComponent,
    RkStateComponent,
    RkSkeletonComponent,
    RkMiniChartComponent,
  ],
  styles: [
    `
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        font-size: 13px;
        line-height: 1.5;
        color: var(--text-secondary);
      }
      .lede strong {
        color: var(--text-primary);
      }
      .rk-table-wrap {
        overflow: auto;
      }
      .rk-table-wrap:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: -2px;
      }
      .rk-table td,
      .rk-table th {
        white-space: nowrap;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .muted {
        color: var(--text-secondary);
      }
      p {
        margin: 0 0 8px;
        font-size: 13px;
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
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
      .rail-list {
        margin: 0;
        padding-left: 16px;
        font-size: 12.5px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <rk-skeleton shape="facts" [count]="8" label="Loading the evaluation…" />
      <rk-skeleton shape="chart" />
    }
    @if (e(); as e) {
      <rk-page-shell
        [trail]="trail()"
        [eyebrow]="
          'Evaluation #' + e.id + ' · ' + e.direction + ' · ' + e.symbol + ' ' + e.timeframe
        "
        [title]="e.direction + ' ' + e.candidateFeatureKey"
        [kpis]="kpis()"
        kpiLabel="Result"
        [asOf]="e.knownAtUtc"
        [source]="sourceLine()"
        [rail]="true"
        testId="fc-ev-summary"
      >
        <ng-container rkStatus>
          <span data-testid="fc-ev-status"><rk-chip [state]="status$(e.status)" /></span>
          @if (e.verdict !== 'None') {
            <rk-chip [state]="verdict$(e.verdict)" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
          <a class="btn btn-sm" [routerLink]="[area, 'entries', e.candidateEntryId]"
            >Open the feature</a
          >
        </ng-container>
        <div rkLede>
          @if (e.verdict !== 'None' || e.status === 'Completed') {
            <p class="lede" data-testid="fc-ev-verdict">
              <strong>{{ verdictLabel[e.verdict] ?? e.verdict }}.</strong>
              {{ verdictText[e.verdict] ?? '' }}
            </p>
          }
        </div>

        @if (refreshError(); as m) {
          <rk-state
            status="error"
            title="Could not refresh — showing the last answer"
            [message]="m"
            [compact]="true"
            (retry)="load(true)"
          />
        }

        @if (e.refusalReason) {
          <rk-section title="Refused" tone="info" testId="fc-ev-refusal">
            <p>Refused: {{ e.refusalReason }}</p>
            <p class="muted">
              The refusal is stored as this evaluation; nothing was fitted and no trial was charged.
              <a
                [routerLink]="[area, 'entries', e.candidateEntryId]"
                data-testid="fc-ev-counterpart"
                >Open the candidate to evaluate its predictor variant</a
              >
            </p>
          </rk-section>
        }

        <rk-section
          title="How it was run"
          hint="Development data of the Studio revision; the holdout is never loaded."
        >
          <rk-fact-grid [facts]="facts()" [columns]="3" />
        </rk-section>

        @if (result(); as r) {
          <rk-section title="Result" testId="fc-ev-result">
            @if (r.reason) {
              <p>{{ r.reason }}</p>
            }
            <p data-testid="fc-ev-delta">
              @if (r.delta; as d) {
                Pooled Brier Δ {{ pooled(d) }} (with − without; negative = the feature helps) ·
                {{ improved(d) }} windows improved · mean per-window Δ
                {{ delta(d.meanFoldDelta) }} · moving blocks of {{ num(d.blockBars) }} bars,
                {{ num(d.resamples) }} resamples
              } @else {
                The paired Brier delta was not computed.
              }
            </p>
          </rk-section>

          <rk-mini-chart
            title="Brier by window, without vs with"
            unit="Brier score (lower is better)"
            note="Test windows in time order, identical for both variants; a gap is a window whose score is undefined."
            [options]="chartOptions()"
            [table]="chartTable()"
            [emptyMessage]="
              r.windows.length ? null : 'No window was scored, so there is nothing to draw.'
            "
            testId="fc-ev-chart"
          />

          <rk-section
            title="Windows"
            [count]="r.windows.length"
            countNoun="windows"
            [flush]="true"
            hint="Expanding fit windows, purged by the horizon; Δ = with − without (negative improves)."
            testId="fc-ev-windows"
          >
            @if (r.windows.length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Evaluation windows table"
              >
                <table class="rk-table">
                  <caption class="sr-only">
                    Each window: fit and test range, rows, Brier, log loss and AUC without and with
                    the feature, and the decision comparison
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" class="num">Window</th>
                      <th scope="col">Fit (UTC days)</th>
                      <th scope="col" class="num">Fit rows</th>
                      <th scope="col">Test (UTC days)</th>
                      <th scope="col" class="num">Test rows</th>
                      <th scope="col" class="num">Brier without</th>
                      <th scope="col" class="num">Brier with</th>
                      <th scope="col" class="num">Δ</th>
                      <th scope="col" class="num">Log loss without → with</th>
                      <th scope="col" class="num">AUC without → with</th>
                      <th scope="col" class="num">Decisions changed</th>
                      <th scope="col" class="num">Trades without → with</th>
                      <th scope="col" class="num">Mean net R without → with</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (w of r.windows; track w.index) {
                      <tr [attr.data-testid]="'fc-ev-win-' + w.index">
                        <td class="num">{{ w.index + 1 }}</td>
                        <td>{{ w.fit }}</td>
                        <td class="num">{{ num(w.fitRows) }}</td>
                        <td>{{ w.test }}</td>
                        <td class="num">{{ num(w.testRows) }}</td>
                        <td class="num">{{ brier(w.brierWithout) }}</td>
                        <td class="num">{{ brier(w.brierWith) }}</td>
                        <td class="num">
                          {{ delta(w.brierDelta) }}
                          @if (w.improved === true) {
                            <rk-chip tone="ok" label="improves" size="sm" />
                          } @else if (w.improved === false) {
                            <rk-chip tone="neutral" label="no gain" size="sm" />
                          }
                        </td>
                        <td class="num"
                          >{{ three(w.logLossWithout) }} → {{ three(w.logLossWith) }}</td
                        >
                        <td class="num">{{ three(w.aucWithout) }} → {{ three(w.aucWith) }}</td>
                        <td class="num">{{ num(w.decisionsChanged) }}</td>
                        <td class="num">{{ w.tradesWithout }} → {{ w.tradesWith }}</td>
                        <td class="num">{{ r3(w.netWithout) }} → {{ r3(w.netWith) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="muted" style="padding: 12px 14px">No window was scored.</p>
            }
          </rk-section>
        } @else if (e.status === 'Queued' || e.status === 'Running') {
          <rk-section title="Pending" tone="info">
            <p role="status" data-testid="fc-ev-pending">
              <rk-chip [state]="status$(e.status)" size="sm" />
              {{ e.status }}: the worker scores it on its next pass; this page updates on its own.
            </p>
          </rk-section>
        }

        <ng-container rkRail>
          <rk-section title="Related records" [level]="3">
            <ul class="rail-list">
              <li>
                <a [routerLink]="[area, 'entries', e.candidateEntryId]"
                  >Feature <code>{{ e.candidateFeatureKey }}</code></a
                >
              </li>
              <li>
                <a
                  [routerLink]="[area, 'evaluations']"
                  [queryParams]="{ featureKey: e.candidateFeatureKey }"
                  >Every evaluation of this feature</a
                >
              </li>
              <li>
                <a [routerLink]="['/research-studio', e.researchStudyId]" data-testid="fc-ev-study"
                  >Studio study #{{ e.researchStudyId }}</a
                >
              </li>
              <li>
                <a
                  [routerLink]="['/research-studio', e.researchStudyId]"
                  [queryParams]="{ tab: 'history' }"
                  data-testid="fc-ev-revision"
                  >Revision {{ e.researchStudyRevisionId }} in the study's history</a
                >
              </li>
              @if (e.exposureProducerKey) {
                <li>
                  <a routerLink="/research-studio/intelligence/freshness"
                    >Research ledger (freshness) — key <code>{{ e.exposureProducerKey }}</code></a
                  >
                </li>
              }
            </ul>
          </rk-section>
          <rk-section title="What this means" [level]="3">
            <ul class="rail-list">
              @if (e.verdict === 'ForecastOnly') {
                <li
                  >The forecasts improve but no decision changes at the threshold: the trading claim
                  is unresolved.</li
                >
              }
              @if (e.status === 'Refused') {
                <li
                  >A diagnostic is never evaluated as a predictor; evaluate its predictor variant
                  instead.</li
                >
              }
              <li
                >Brier Δ is with − without: below zero, the feature makes the forecasts better.</li
              >
              <li
                >Both variants are fitted on the same windows of development data; the holdout is
                never loaded.</li
              >
            </ul>
          </rk-section>
          <rk-section title="Provenance" [level]="3">
            <div class="chips">
              <rk-chip kind="fact" key="requested by" [label]="e.requestedBy" />
              @if (e.exposureProducerKey) {
                <rk-chip kind="fact" key="ledger" [label]="e.exposureProducerKey" [mono]="true" />
              }
              <rk-chip kind="fact" key="known" [label]="stamp(e.knownAtUtc)" />
            </div>
          </rk-section>
        </ng-container>
      </rk-page-shell>
    } @else if (state().status !== 'loading') {
      <rk-state
        [panel]="state()"
        permission="smx.read"
        why="evaluations are an smx.read view"
        emptyText="The engine returned nothing for this evaluation."
        (retry)="load()"
      />
    }
  `,
})
export class FeatureEvaluationPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly theme = inject(ThemeService);
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = FC_AREA;
  readonly num = num;
  readonly verdictLabel = VERDICT_LABEL;
  readonly verdictText = VERDICT_TEXT;
  readonly id = signal(0);
  readonly state = signal<PanelState<FeatureEvaluation>>(IDLE);
  readonly loading = signal(false);
  readonly refreshError = signal<string | null>(null);
  readonly e = computed(() => this.state().data);
  readonly result = computed(() => {
    const r = evaluationResultOf(this.e());
    return r && (r.windows.length || r.delta || this.e()?.status === 'Completed') ? r : null;
  });
  readonly baseline = computed(() => (this.e() ? baselineOf(this.e()!) : []));

  readonly trail = computed<RkCrumb[]>(() => {
    const e = this.e();
    if (!e) return [];
    return [
      { label: 'Catalogue', route: [FC_AREA, 'entries'] },
      {
        kind: 'Feature',
        label: e.candidateFeatureKey,
        route: [FC_AREA, 'entries', e.candidateEntryId],
      },
      { label: 'Evaluations', route: [FC_AREA, 'evaluations'] },
      { kind: 'Evaluation', label: `#${e.id}` },
    ];
  });

  readonly sourceLine = computed(() => {
    const e = this.e();
    if (!e) return null;
    return `${e.completedAtUtc ? 'completed ' + utcStamp(e.completedAtUtc) : 'not completed yet'} · development data, holdout never loaded`;
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const e = this.e();
    const r = this.result();
    if (!e || !r) return [];
    const d = r.delta;
    return [
      {
        label: 'Pooled Brier Δ',
        value: d ? brierDeltaText(d.pooledDelta) : null,
        caption: 'with − without; lower Brier is better',
        delta:
          d && d.ciLow !== null && d.ciHigh !== null
            ? `95 % CI [${brierDeltaText(d.ciLow)}, ${brierDeltaText(d.ciHigh)}]`
            : undefined,
        deltaTone: d && d.ciHigh !== null && d.ciHigh < 0 ? 'good' : 'neutral',
        testId: 'fc-ev-pooled',
      },
      {
        label: 'Windows improved',
        value: d ? ofTotal(d.foldsImproved, d.folds) : null,
        unit: 'windows',
        testId: 'fc-ev-improved',
      },
      {
        label: 'Decisions changed',
        value: num(r.decisionsChanged),
        unit: 'decisions',
        caption: `at the registered threshold ${num(e.decisionThreshold, 2)}`,
        testId: 'fc-ev-decisions',
      },
      {
        label: 'Trading claim',
        value: r.tradingClaim === 'notSupported' ? 'not supported' : r.tradingClaim,
      },
      {
        label: 'Rows',
        value: num(r.rows),
        unit: 'rows',
        caption: r.fromUtc
          ? `${utcStamp(r.fromUtc, false)} – ${utcStamp(r.toUtc, false)}`
          : undefined,
      },
      {
        label: 'Trials charged',
        value: num(e.trials),
        unit: 'trials',
        caption: 'to the research ledger',
      },
    ];
  });

  readonly facts = computed<RkFact[]>(() => {
    const e = this.e();
    if (!e) return [];
    const r = this.result();
    const base = this.baseline();
    return [
      {
        label: 'Study',
        value: `#${e.researchStudyId}`,
        route: ['/research-studio', e.researchStudyId],
        aside: `revision ${e.researchStudyRevisionId}`,
      },
      { label: 'Market', value: `${e.symbol} ${e.timeframe}` },
      { label: 'Baseline', value: base.length ? base.join(', ') : 'the study’s first feature set' },
      {
        label: 'Windows',
        value: `${num(e.windows)} expanding fit windows`,
        aside: `purged by ${num(e.horizonBars)} bars`,
      },
      {
        label: 'Decision threshold',
        value: num(e.decisionThreshold, 2),
        unit: 'probability',
        aside: 'the study’s registered threshold',
      },
      {
        label: 'Block bootstrap',
        value: r?.delta ? `${num(r.delta.blockBars)} bars` : null,
        aside: r?.delta ? `${num(r.delta.resamples)} resamples` : undefined,
        empty: 'not computed',
      },
      {
        label: 'Trading claim',
        value: r ? (TRADING_CLAIM_TEXT[r.tradingClaim] ?? r.tradingClaim) : null,
        empty: 'not assessed yet',
        wide: true,
        testId: 'fc-ev-claim',
      },
      { label: 'Requested', value: utcStamp(e.requestedAtUtc), aside: `by ${e.requestedBy}` },
      {
        label: 'Completed',
        value: e.completedAtUtc ? utcStamp(e.completedAtUtc) : null,
        empty: 'not yet',
      },
      { label: 'Known', value: utcStamp(e.knownAtUtc) },
      {
        label: 'Ledger key',
        value: e.exposureProducerKey,
        mono: true,
        empty: 'none (nothing charged)',
      },
    ];
  });

  readonly chartOptions = computed(() =>
    rkStyleChart(brierWindowsChart(this.result()?.windows ?? []), this.theme.theme() === 'dark'),
  );
  readonly chartTable = computed<RkChartTable | null>(() => {
    const w = this.result()?.windows ?? [];
    if (!w.length) return null;
    return {
      columns: ['Window', 'Brier without', 'Brier with', 'Δ (with − without)'],
      rows: w.map((x) => [
        `W${x.index + 1}`,
        brierText(x.brierWithout),
        brierText(x.brierWith),
        brierDeltaText(x.brierDelta),
      ]),
    };
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes().subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  status$(s: string) {
    return evaluationStatusState(s);
  }
  verdict$(v: string) {
    return evaluationVerdictState(v);
  }
  brier(v: number | null): string {
    return brierText(v);
  }
  delta(v: number | null): string {
    return brierDeltaText(v);
  }
  pooled(d: { pooledDelta: number | null; ciLow: number | null; ciHigh: number | null }): string {
    const t = pooledDeltaText(d);
    return t.includes('[') ? t.replace(' [', ', 95 % interval [') : t;
  }
  improved(d: { folds: number; foldsImproved: number }): string {
    return windowsImprovedText(d);
  }
  three(v: number | null): string {
    return num(v, 3);
  }
  r3(v: number | null): string {
    return v === null ? '—' : `${num(v, 3)} R`;
  }
  stamp(iso: string): string {
    return utcStamp(iso);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such evaluation id.' });
      return;
    }
    const had = this.state().status === 'ready';
    if (!quiet || !had) this.state.set(LOADING);
    this.loading.set(true);
    this.api.evaluation(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = envelopeState(r, 'The evaluation could not be read.');
        if (quiet && had && next.status !== 'ready') {
          this.refreshError.set(next.message);
          return;
        }
        this.refreshError.set(null);
        this.state.set(next);
      },
      error: (err) => {
        this.loading.set(false);
        const next = failureState<FeatureEvaluation>(err, 'The evaluation could not be read.');
        if (quiet && had) {
          this.refreshError.set(next.message);
          return;
        }
        this.state.set(next);
      },
    });
  }
}
