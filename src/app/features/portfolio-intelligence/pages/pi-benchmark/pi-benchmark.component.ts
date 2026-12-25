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
import { RouterLink } from '@angular/router';
import type { EChartsOption } from 'echarts';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ThemeService } from '@core/theme/theme.service';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkMiniChartComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSplitViewComponent,
  num,
  ofTotal,
  rkStyleChart,
  utcStamp,
  type RkChartTable,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  BENCHMARK_CONFIRM_WORD,
  PASS_RATE_LABEL,
  PASS_RATE_TARGET,
  benchmarkState,
  metricsOf,
  passRatePct,
  passRateState,
  passRateText,
  ratioText,
} from '../../model/pi-investigate';
import { positiveId, typedMatches } from '../../model/pi-logic';
import { piRoute, riRoute } from '../../model/pi-routes';
import { conflictText, isConflict } from '../../model/pi-guard';
import { PiActivityService } from '../../services/pi-activity.service';
import { idempotencyKey } from '../../services/pi-author-api.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import type {
  PortfolioBenchmarkRunDto,
  PortfolioBenchmarkSuiteDto,
} from '../../types/pi-investigate.types';

const RUNS_PAGE = 20;

/**
 * The portfolio judgment benchmark (FR-P23 v3): the suite (`pi-benchmark/3`: cases / variants / checks with their
 * denominators, the sealed and retired cases, "needs replenishing", and the RI-10 challenges BLOCKED, never scored),
 * the runs with their pass rate against the bar, and a new run (`portfolio.admin`, in a drawer): an offline reference
 * run, or the sealed real-model run that spends the named mandate's model budget — confirmed with the typed word. The
 * 90 % bar is a PLAN DEFAULT and says so wherever it is shown. A run without a pass rate is "not scored", never "below".
 */
@Component({
  selector: 'app-pi-benchmark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    ConfirmDialogComponent,
    TypedConfirmComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkMiniChartComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSplitViewComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .rate {
        display: grid;
        grid-template-columns: minmax(64px, 120px) auto;
        gap: 2px 8px;
        align-items: center;
      }
      .rate .pi-bar {
        position: relative;
        overflow: visible;
      }
      .rate .ref {
        position: absolute;
        top: -2px;
        bottom: -2px;
        width: 2px;
        background: var(--text-secondary);
      }
      .form {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .form label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .problem {
        color: var(--loss);
        font-size: 12px;
        margin: 0;
      }
      .list {
        margin: 0;
        padding-left: 1.1rem;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Judgment benchmark"
      eyebrow="Portfolio Intelligence · Investigate"
      [lede]="lede"
      [kpis]="kpis()"
      kpiLabel="Suite"
      [asOf]="readAt()"
      [source]="s() ? 'engine suite ' + s()!.version : 'engine suite'"
      testId="pi-bm-page"
    >
      <ng-container rkActions>
        @if (canAdmin) {
          <button
            type="button"
            class="btn btn-sm btn-primary"
            (click)="formOpen.set(true)"
            data-testid="pi-bm-new"
          >
            New run…
          </button>
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>

      <ng-container rkNotice>
        @if (notice(); as n) {
          <div
            class="notice"
            [class]="'notice notice--' + n.tone"
            role="status"
            data-testid="pi-bm-notice"
          >
            <span>{{ n.text }}</span>
            @if (n.runId) {
              <a [routerLink]="piRoute.benchmarkRun(n.runId)">Open run #{{ n.runId }}</a>
            }
          </div>
        }
      </ng-container>

      <rk-split-view
        [open]="formOpen()"
        title="New benchmark run"
        eyebrow="Judgment benchmark"
        testId="pi-bm-form"
        (closed)="formOpen.set(false)"
      >
        <div class="pi-stack">
          <app-pi-state
            [state]="suite()"
            shape="facts"
            unavailableTestId="pi-bm-unavailable"
            (retry)="load()"
          />

          @if (s(); as s) {
            <div class="pi-pair">
              <rk-section
                [title]="'Suite ' + s.version"
                hint="How the reference analyst scores on the current catalogue."
                testId="pi-bm-suite"
              >
                <rk-fact-grid [facts]="suiteFacts()" [columns]="2" />
                @if (s.newCases.length) {
                  <p class="small"
                    ><strong>New in this version:</strong> {{ s.newCases.join(', ') }}</p
                  >
                }
              </rk-section>
              <rk-section
                title="Blocked on RI-10"
                [count]="s.ri10Dependent.length"
                countNoun="cases"
                hint="Challenges that need RI-10 scoped stopping: never scored until it is installed."
                tone="warn"
              >
                <ul class="list" data-testid="pi-bm-ri10">
                  @for (d of s.ri10Dependent; track d.id) {
                    <li>
                      <strong>{{ d.id }}</strong> — {{ d.challenge }}
                      <span class="muted"
                        >({{ d.dependency }}; scored: {{ d.scored ? 'yes' : 'no' }})</span
                      >
                    </li>
                  } @empty {
                    <li class="muted">None.</li>
                  }
                </ul>
              </rk-section>
            </div>
          }

          <rk-section
            title="Runs"
            [count]="runsTotal()"
            countNoun="runs"
            [hint]="'Newest first. The bar: ' + passRateLabel + '.'"
            [flush]="runRows().length > 0"
          >
            <app-pi-state
              [state]="runs()"
              shape="table"
              emptyText="No benchmark run yet. An administrator starts one from New run."
              (retry)="loadRuns()"
            />
            @if (runRows().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Benchmark runs table"
              >
                <table class="rk-table" data-testid="pi-bm-runs-table">
                  <caption class="sr-only"> Benchmark runs, newest first · times in UTC </caption>
                  <thead>
                    <tr>
                      <th scope="col">Run</th>
                      <th scope="col">Status</th>
                      <th scope="col">Mode · model</th>
                      <th scope="col" class="num">Scored</th>
                      <th scope="col">Pass rate (bar 90 %, plan default)</th>
                      <th scope="col">Exit met</th>
                      <th scope="col" class="num">Tokens</th>
                      <th scope="col">Mandate</th>
                      <th scope="col">Started (UTC)</th>
                      <th scope="col">Completed (UTC)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of runRows(); track r.id) {
                      <tr [attr.data-testid]="'pi-bm-run-' + r.id">
                        <td>
                          <a [routerLink]="piRoute.benchmarkRun(r.id)">#{{ r.id }} {{ r.label }}</a>
                          @if (r.statusReason) {
                            <div class="small muted">{{ r.statusReason }}</div>
                          }
                        </td>
                        <td><rk-chip [state]="runState(r.status)" size="sm" /></td>
                        <td class="small">
                          {{ r.mode }}{{ r.provider ? ' · ' + r.provider : ''
                          }}{{ r.modelId ? ' ' + r.modelId : '' }}
                          <div class="muted">prompt {{ r.promptVersion }}</div>
                        </td>
                        <td class="num">{{ ofTotal(r.casesScored, r.caseCount) }}</td>
                        <td [attr.data-testid]="'pi-bm-rate-' + r.id">
                          @let m = metrics(r);
                          @if (pct(m) !== null) {
                            <div class="rate">
                              <span
                                class="pi-bar"
                                [class.pi-bar--ok]="(m?.passRate ?? 0) >= target"
                                [class.pi-bar--bad]="(m?.passRate ?? 0) < target"
                                aria-hidden="true"
                                ><span [style.width.%]="pct(m)"></span
                                ><i class="ref" [style.left.%]="target * 100"></i
                              ></span>
                              <span class="small">{{ rate(m) }}</span>
                            </div>
                          } @else {
                            <rk-chip [state]="rateState(m)" size="sm" />
                          }
                        </td>
                        <td>{{ r.exitCriteriaMet ? 'yes' : 'no' }}</td>
                        <td class="num">{{ num(r.tokensUsed) }}</td>
                        <td class="small">
                          @if (r.mandateId) {
                            <a [routerLink]="riRoute.mandate(r.mandateId)"
                              >mandate #{{ r.mandateId }}</a
                            >
                          } @else {
                            <span class="muted">none (offline)</span>
                          }
                        </td>
                        <td class="small">{{ stamp(r.startedAtUtc) }}</td>
                        <td class="small">{{
                          r.completedAtUtc ? stamp(r.completedAtUtc) : 'not finished'
                        }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            <div rkFooter class="pager" data-testid="pi-bm-pager">
              @if (runsTotal() > 0) {
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="runsPage() <= 1"
                  (click)="goRuns(runsPage() - 1)"
                >
                  Previous
                </button>
                <span class="small"
                  >Showing {{ runsFrom() }}–{{ runsTo() }} of {{ num(runsTotal()) }}</span
                >
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="runsPage() * runsSize >= runsTotal()"
                  (click)="goRuns(runsPage() + 1)"
                >
                  Next
                </button>
              }
            </div>
          </rk-section>

          @if (chartRows().length > 1) {
            <rk-mini-chart
              title="Pass rate by run"
              unit="% of scored cases"
              note="runs on this page, oldest left · dashed line = the 90 % plan-default bar"
              [options]="chartOptions()"
              [table]="chartTable()"
              testId="pi-bm-chart"
            />
          }
        </div>

        <div rkDetail>
          @if (canAdmin) {
            <form class="form" (ngSubmit)="review()" aria-label="New benchmark run">
              <label>
                Mode
                <select class="input" name="mode" [(ngModel)]="mode" data-testid="pi-bm-mode">
                  <option value="offline">Offline (reference analyst, no model)</option>
                  <option value="realModel">Sealed real model (spends model budget)</option>
                </select>
              </label>
              @if (mode === 'realModel') {
                <label>
                  Mandate id (charged)
                  <input
                    class="input"
                    name="mandate"
                    inputmode="numeric"
                    autocomplete="off"
                    [(ngModel)]="mandateText"
                    data-testid="pi-bm-mandate"
                  />
                  <span class="small"
                    >The mandate whose model budget pays for every sealed case.
                    <a routerLink="/research-studio/intelligence/programmes"
                      >Find a mandate</a
                    ></span
                  >
                </label>
              }
              <label>
                Label (optional)
                <input
                  class="input"
                  name="label"
                  maxlength="100"
                  [(ngModel)]="label"
                  data-testid="pi-bm-label"
                />
              </label>
              @for (p of formProblems(); track p) {
                <p class="problem" role="alert">{{ p }}</p>
              }
              <p class="small muted">
                {{
                  mode === 'realModel'
                    ? 'A real-model run spends model budget and retires the cases it exposes.'
                    : 'An offline run spends no model budget.'
                }}
                You confirm with the typed word {{ confirmWord }} next.
              </p>
              <div>
                <button type="submit" class="btn btn-sm btn-primary" data-testid="pi-bm-start">
                  Start run…
                </button>
              </div>
            </form>
          }
        </div>
      </rk-split-view>
    </rk-page-shell>

    <app-confirm-dialog
      [open]="confirming()"
      [title]="
        mode === 'realModel'
          ? 'Start a sealed real-model benchmark run?'
          : 'Start an offline benchmark run?'
      "
      [message]="confirmText()"
      confirmLabel="Start run"
      [loading]="busy()"
      [confirmDisabled]="typedProblems().length > 0"
      (confirm)="start()"
      (cancelled)="confirming.set(false)"
    >
      <app-typed-confirm [word]="confirmWord" [(typed)]="typed" />
      @if (dialogError()) {
        <p class="small bad" role="alert" data-testid="pi-bm-dialog-error">{{ dialogError() }}</p>
      }
    </app-confirm-dialog>
  `,
})
export class PiBenchmarkPageComponent implements OnInit {
  private readonly api = inject(PiInvestigateApiService);
  private readonly auth = inject(AuthService);
  private readonly theme = inject(ThemeService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.PortfolioAdmin);
  readonly passRateLabel = PASS_RATE_LABEL;
  readonly target = PASS_RATE_TARGET;
  readonly confirmWord = BENCHMARK_CONFIRM_WORD;
  readonly lede = `Does Portfolio Intelligence's judgment pass its bar — ${PASS_RATE_LABEL}, zero out-of-vocabulary answers, every family scored? Nothing here waits for you.`;
  readonly ratio = ratioText;
  readonly ofTotal = ofTotal;
  readonly num = num;
  readonly runState = benchmarkState;
  readonly metrics = (r: PortfolioBenchmarkRunDto) => metricsOf(r.metrics);
  readonly rate = passRateText;
  readonly rateState = passRateState;
  readonly pct = passRatePct;
  readonly piRoute = piRoute;
  readonly riRoute = riRoute;
  readonly runsSize = RUNS_PAGE;
  mode: 'offline' | 'realModel' = 'offline';
  mandateText = '';
  label = '';

  readonly suite = signal<PiState<PortfolioBenchmarkSuiteDto>>(LOADING);
  readonly runs = signal<PiState<PagedData<PortfolioBenchmarkRunDto>>>(LOADING);
  readonly s = computed(() => (this.suite().status === 'ready' ? this.suite().data : null));
  readonly runRows = computed(() =>
    this.runs().status === 'ready' ? (this.runs().data?.data ?? []) : [],
  );
  readonly runsPage = signal(1);
  readonly runsTotal = computed(() =>
    this.runs().status === 'ready'
      ? (this.runs().data?.pager?.totalItemCount ?? this.runRows().length)
      : 0,
  );
  readonly runsFrom = computed(() =>
    this.runsTotal() ? (this.runsPage() - 1) * RUNS_PAGE + 1 : 0,
  );
  readonly runsTo = computed(() => (this.runsPage() - 1) * RUNS_PAGE + this.runRows().length);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly formOpen = signal(false);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly formProblems = signal<string[]>([]);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string; runId?: number } | null>(
    null,
  );
  readonly typedProblems = computed(() =>
    typedMatches(this.typed(), this.confirmWord) ? [] : [`Type ${this.confirmWord} to confirm.`],
  );
  readonly confirmText = computed(() =>
    this.mode === 'realModel'
      ? `The organisation's deep model answers every sealed case as the PortfolioAnalyst (temperature 0). Each case is reserved on mandate #${this.mandateText.trim()} and settled with its tokens: this SPENDS model budget, and the exposed cases are retired.`
      : 'The reference analyst (deterministic answers) is scored offline — no model budget is spent.',
  );

  readonly kpis = computed<RkKpi[]>(() => {
    const s = this.s();
    if (!s) return [];
    return [
      {
        label: 'Cases passed',
        value: ofTotal(s.casesPassed, s.cases),
        caption: 'reference analyst',
        testId: 'pi-bm-kpi-cases',
      },
      {
        label: 'Variants passed',
        value: ofTotal(s.variantsPassed, s.variants),
        caption: 'paraphrases, renames, controls',
      },
      { label: 'Checks passed', value: ofTotal(s.checksPassed, s.checks) },
      {
        label: 'Sealed / retired',
        value: `${num(s.sealedCases)} / ${num(s.retiredCases)}`,
        unit: 'cases',
        caption: 'retired = exposed to a real model',
      },
      {
        label: 'Catalogue',
        value: s.needsReplenishing ? 'Needs replenishing' : 'Sufficient',
        caption: `${s.ri10Dependent.length} cases blocked on RI-10`,
        tone: s.needsReplenishing ? 'warn' : undefined,
        testId: 'pi-bm-replenish',
      },
    ];
  });

  readonly suiteFacts = computed<RkFact[]>(() => {
    const s = this.s();
    if (!s) return [];
    return [
      {
        label: 'Cases',
        value: ratioText(s.casesPassed, s.cases),
        aside: 'pass (reference analyst)',
      },
      { label: 'Variants', value: ratioText(s.variantsPassed, s.variants) },
      { label: 'Checks', value: ratioText(s.checksPassed, s.checks) },
      { label: 'Decline-every-change variants', value: num(s.declineEveryChangeVariants) },
      { label: 'Genuine-improvement variants', value: num(s.genuineImprovementVariants) },
      {
        label: 'Sealed / retired',
        value: `${num(s.sealedCases)} sealed · ${num(s.retiredCases)} retired`,
      },
      { label: 'Catalogue digest', value: s.catalogueDigest, mono: true },
    ];
  });

  /** Runs with a pass rate, oldest first (derived from the rows on this page only). */
  readonly chartRows = computed(() =>
    [...this.runRows()]
      .filter((r) => passRatePct(metricsOf(r.metrics)) !== null)
      .sort((a, b) => a.startedAtUtc.localeCompare(b.startedAtUtc)),
  );
  readonly chartOptions = computed<EChartsOption>(() => {
    const rows = this.chartRows();
    const option = {
      tooltip: { trigger: 'axis', valueFormatter: (v: unknown) => `${Number(v).toFixed(1)} %` },
      grid: { left: 44, right: 16, top: 16, bottom: 28 },
      xAxis: { type: 'category', data: rows.map((r) => `#${r.id}`) },
      yAxis: { type: 'value', min: 0, max: 100, name: '%' },
      series: [
        {
          name: 'Pass rate',
          type: 'line',
          data: rows.map((r) => Number(passRatePct(metricsOf(r.metrics))!.toFixed(1))),
          showSymbol: true,
          markLine: {
            symbol: 'none',
            silent: true,
            lineStyle: { type: 'dashed' },
            label: { formatter: '90 % (plan default)' },
            data: [{ yAxis: PASS_RATE_TARGET * 100 }],
          },
        },
      ],
    } as EChartsOption;
    return rkStyleChart(option, this.theme.theme() === 'dark');
  });
  readonly chartTable = computed<RkChartTable>(() => ({
    columns: ['Run', 'Started (UTC)', 'Pass rate'],
    rows: this.chartRows().map((r) => [
      `#${r.id}`,
      utcStamp(r.startedAtUtc),
      passRateText(metricsOf(r.metrics)),
    ]),
  }));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('benchmark').subscribe(() => this.loadRuns());
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null): string {
    return utcStamp(iso);
  }

  /** Kept for callers / specs: the pass rate of a run, or "not scored". */
  passRate(r: PortfolioBenchmarkRunDto): string {
    return passRateText(metricsOf(r.metrics));
  }

  load(): void {
    this.loading.set(true);
    if (this.suite().status !== 'ready') this.suite.set(LOADING);
    this.api.suite().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.suite.set(piEnvelope(r, 'The engine refused the suite.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.suite.set(piFailure(e, 'Could not load the suite.'));
      },
    });
    this.loadRuns();
  }

  goRuns(p: number): void {
    this.runsPage.set(p);
    this.loadRuns();
  }

  loadRuns(): void {
    this.api.runs(this.runsPage(), RUNS_PAGE).subscribe({
      next: (r) =>
        this.runs.set(piEnvelope(r, 'The engine refused the runs.', (d) => !d?.data?.length)),
      error: (e) => this.runs.set(piFailure(e, 'Could not load the runs.')),
    });
  }

  review(): void {
    const p: string[] = [];
    if (this.mode === 'realModel' && positiveId(this.mandateText.trim()) === null)
      p.push('A real-model run names the mandate it is charged to.');
    if (this.label.length > 100) p.push('The label is at most 100 characters.');
    this.formProblems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.dialogError.set(null);
    this.runKey = idempotencyKey('console:pi:benchmark-run');
    this.confirming.set(true);
  }

  /**
   * One idempotency key per opening of the confirmation (contract §13): a double submit or a retry of the same
   * confirmation queues ONE run and the replay answers the same run id. No expected version (a queue has no prior state).
   */
  private runKey: string | null = null;

  start(): void {
    if (this.typedProblems().length || this.busy()) return;
    this.busy.set(true);
    this.dialogError.set(null);
    this.runKey ??= idempotencyKey('console:pi:benchmark-run');
    this.api
      .queueRun({
        mode: this.mode,
        mandateId: this.mode === 'realModel' ? positiveId(this.mandateText.trim()) : null,
        label: this.label.trim() || null,
        idempotencyKey: this.runKey,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          if (r?.status && typeof r.data === 'number') {
            this.confirming.set(false);
            this.formOpen.set(false);
            this.notice.set({
              tone: 'ok',
              text: r.message || 'Benchmark run queued.',
              runId: r.data,
            });
            this.loadRuns();
          } else if (r?.responseCode === '-202-approval') {
            this.confirming.set(false);
            this.formOpen.set(false);
            this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
          } else if (isConflict(r)) {
            // The key is still in progress / was reused for a different request: in the dialog, in words.
            this.dialogError.set(conflictText(r));
          } else {
            this.dialogError.set(r?.message || 'The engine refused the run.');
          }
        },
        error: (e) => {
          this.busy.set(false);
          this.dialogError.set(
            isConflict(e)
              ? conflictText(e)
              : writeFailure(e, 'The engine refused the run.').message,
          );
        },
      });
  }
}
