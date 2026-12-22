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

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  BENCHMARK_CONFIRM_WORD,
  PASS_RATE_LABEL,
  benchmarkTone,
  metricsOf,
  ratioText,
} from '../../model/pi-investigate';
import { positiveId, typedMatches, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import type {
  PortfolioBenchmarkRunDto,
  PortfolioBenchmarkSuiteDto,
} from '../../types/pi-investigate.types';

/**
 * The portfolio judgment benchmark (FR-P23 v3): the suite (`pi-benchmark/3`: cases / variants / checks with their
 * denominators, the sealed and retired cases, "needs replenishing", and the two RI-10 challenges BLOCKED, never scored),
 * the runs, and a new run (`portfolio.admin`): an offline reference run, or the sealed real-model run that spends the
 * named mandate's model budget — confirmed with the typed word. The 90 % bar is a PLAN DEFAULT.
 */
@Component({
  selector: 'app-pi-benchmark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ConfirmDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Judgment benchmark</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      Exit bar: {{ passRateLabel }}, zero out-of-vocabulary answers, every family scored.
    </p>

    @if (suite().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-bm-unavailable">
        <strong>Not available yet.</strong> This engine does not serve the PI-4 benchmark yet.
      </p>
    } @else {
      <app-rs-panel-state [state]="suitePanel()" (retry)="load()" />
    }
    @if (s(); as s) {
      <section class="panel" aria-labelledby="pi-bm-suite" data-testid="pi-bm-suite">
        <h3 id="pi-bm-suite">Suite {{ s.version }}</h3>
        <dl class="kv small">
          <dt>Cases</dt>
          <dd>{{ ratio(s.casesPassed, s.cases) }} pass (reference analyst)</dd>
          <dt>Variants</dt>
          <dd>
            {{ ratio(s.variantsPassed, s.variants) }} · decline-every-change
            {{ s.declineEveryChangeVariants }} · genuine improvement
            {{ s.genuineImprovementVariants }}
          </dd>
          <dt>Checks</dt>
          <dd>{{ ratio(s.checksPassed, s.checks) }}</dd>
          <dt>Sealed / retired</dt>
          <dd>
            {{ s.sealedCases }} sealed · {{ s.retiredCases }} retired
            @if (s.needsReplenishing) {
              <span class="pill tone-warn" data-testid="pi-bm-replenish">needs replenishing</span>
            }
          </dd>
          <dt>New in v3</dt>
          <dd>{{ s.newCases.join(', ') }}</dd>
          <dt>Catalogue digest</dt>
          <dd>
            <code>{{ s.catalogueDigest }}</code>
          </dd>
        </dl>
        <h4>Blocked on RI-10 (never scored)</h4>
        <ul class="small" data-testid="pi-bm-ri10">
          @for (d of s.ri10Dependent; track d.id) {
            <li>
              <strong>{{ d.id }}</strong> — {{ d.challenge }}
              <span class="muted">({{ d.dependency }}; scored: {{ d.scored ? 'yes' : 'no' }})</span>
            </li>
          }
        </ul>
      </section>
    }

    @if (canAdmin) {
      <section class="panel" aria-labelledby="pi-bm-new" data-testid="pi-bm-new">
        <h3 id="pi-bm-new">New run</h3>
        <form class="filters" (ngSubmit)="review()" aria-label="New benchmark run">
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
                [(ngModel)]="mandateText"
                data-testid="pi-bm-mandate"
              />
            </label>
          }
          <label>
            Label
            <input
              class="input"
              name="label"
              maxlength="100"
              [(ngModel)]="label"
              data-testid="pi-bm-label"
            />
          </label>
          <button type="submit" class="btn btn-sm btn-primary" data-testid="pi-bm-start">
            Start run…
          </button>
        </form>
        @for (p of formProblems(); track p) {
          <p class="small bad" role="alert">{{ p }}</p>
        }
        @if (notice(); as n) {
          <div
            class="notice"
            [class]="'notice notice--' + n.tone"
            role="status"
            data-testid="pi-bm-notice"
          >
            <span>{{ n.text }}</span>
            @if (n.runId) {
              <a [routerLink]="['/portfolio-intelligence/benchmark/runs', n.runId]"
                >Open run #{{ n.runId }}</a
              >
            }
          </div>
        }
      </section>
    }

    <section class="panel" aria-labelledby="pi-bm-runs">
      <h3 id="pi-bm-runs">Runs</h3>
      <app-rs-panel-state
        [state]="runsPanel()"
        (retry)="loadRuns()"
        emptyText="No benchmark run yet."
      />
      @if (runRows().length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Benchmark runs">
          <table class="tbl" data-testid="pi-bm-runs-table">
            <caption class="sr-only">
              Benchmark runs, newest first
            </caption>
            <thead>
              <tr>
                <th scope="col">Run</th>
                <th scope="col">Status</th>
                <th scope="col">Mode · model</th>
                <th scope="col">Scored / cases</th>
                <th scope="col">Pass rate</th>
                <th scope="col">Exit met</th>
                <th scope="col">Started (UTC)</th>
              </tr>
            </thead>
            <tbody>
              @for (r of runRows(); track r.id) {
                <tr [attr.data-testid]="'pi-bm-run-' + r.id">
                  <td>
                    <a [routerLink]="['/portfolio-intelligence/benchmark/runs', r.id]"
                      >#{{ r.id }} {{ r.label }}</a
                    >
                  </td>
                  <td>
                    <span class="pill" [class]="'pill tone-' + tone(r.status)">{{ r.status }}</span>
                  </td>
                  <td class="small">{{ r.mode }}{{ r.modelId ? ' · ' + r.modelId : '' }}</td>
                  <td>{{ r.casesScored }} / {{ r.caseCount }}</td>
                  <td>{{ passRate(r) }}</td>
                  <td>{{ r.exitCriteriaMet ? 'yes' : 'no' }}</td>
                  <td>{{ utc(r.startedAtUtc) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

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
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.PortfolioAdmin);
  readonly passRateLabel = PASS_RATE_LABEL;
  readonly confirmWord = BENCHMARK_CONFIRM_WORD;
  readonly ratio = ratioText;
  readonly tone = benchmarkTone;
  readonly utc = utc;
  mode: 'offline' | 'realModel' = 'offline';
  mandateText = '';
  label = '';

  readonly suite = signal<PiState<PortfolioBenchmarkSuiteDto>>(LOADING);
  readonly runs = signal<PiState<PagedData<PortfolioBenchmarkRunDto>>>(LOADING);
  readonly suitePanel = computed(() => asPanel(this.suite()));
  readonly runsPanel = computed(() => asPanel(this.runs()));
  readonly s = computed(() => (this.suite().status === 'ready' ? this.suite().data : null));
  readonly runRows = computed(() =>
    this.runs().status === 'ready' ? (this.runs().data?.data ?? []) : [],
  );
  readonly loading = signal(false);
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

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('benchmark').subscribe(() => this.loadRuns());
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  passRate(r: PortfolioBenchmarkRunDto): string {
    const m = metricsOf(r.metrics);
    return m?.passRate !== undefined ? `${(m.passRate * 100).toFixed(1)} %` : '—';
  }

  load(): void {
    this.loading.set(true);
    if (this.suite().status !== 'ready') this.suite.set(LOADING);
    this.api.suite().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.suite.set(piEnvelope(r, 'The engine refused the suite.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.suite.set(piFailure(e, 'Could not load the suite.'));
      },
    });
    this.loadRuns();
  }

  loadRuns(): void {
    this.api.runs(1, 50).subscribe({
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
    this.confirming.set(true);
  }

  start(): void {
    if (this.typedProblems().length) return;
    this.busy.set(true);
    this.dialogError.set(null);
    this.api
      .queueRun({
        mode: this.mode,
        mandateId: this.mode === 'realModel' ? positiveId(this.mandateText.trim()) : null,
        label: this.label.trim() || null,
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          if (r?.status && typeof r.data === 'number') {
            this.confirming.set(false);
            this.notice.set({
              tone: 'ok',
              text: r.message || 'Benchmark run queued.',
              runId: r.data,
            });
            this.loadRuns();
          } else if (r?.responseCode === '-202-approval') {
            this.confirming.set(false);
            this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
          } else {
            this.dialogError.set(r?.message || 'The engine refused the run.');
          }
        },
        error: (e) => {
          this.busy.set(false);
          this.dialogError.set(writeFailure(e, 'The engine refused the run.').message);
        },
      });
  }
}
