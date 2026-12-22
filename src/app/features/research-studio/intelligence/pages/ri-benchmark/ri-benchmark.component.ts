import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
  type WritableSignal,
} from '@angular/core';
import { DatePipe, KeyValuePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';

import type { PagedData, ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  TypedConfirmComponent,
  typedMatches,
} from '@shared/components/typed-confirm/typed-confirm.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { rateText, runStatusTone, startRunProblems } from '../../model/ri-judgment';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService } from '../../services/ri-api.service';
import { RiJudgmentApiService } from '../../services/ri-judgment-api.service';
import {
  BENCHMARK_MODES,
  BENCHMARK_RETRIEVALS,
  type BenchmarkMode,
  type BenchmarkRetrieval,
  type ResearchBenchmarkRun,
  type ResearchBenchmarkSuite,
  type ResearchEvalCase,
  type StartBenchmarkRunRequest,
} from '../../types/ri-judgment.types';

const PAGE = 20;

/**
 * The decision benchmark (RI-8, FR-34): the frozen suites (catalogue version, digest, families, cases per variant,
 * sealed vs retired, "needs replenishing"), the runs with their metrics (counts AND denominators — see each run), and the
 * agent eval harness catalogue (`GET evals/cases`). Starting a run is intel.admin and optional: `offline` replays
 * recorded responses (no network); `realModel` is the sealed runner, off by default in the engine, charged to an Active
 * mandate — typed confirmation. Case questions and expectations are sealed material: only intel.admin sees them (run page).
 */
@Component({
  selector: 'app-ri-benchmark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    KeyValuePipe,
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    PanelStateComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-benchmark-notice"
      >
        <span>{{ n.text }}</span>
        <button
          type="button"
          class="btn btn-sm"
          (click)="notice.set(null)"
          aria-label="Dismiss message"
        >
          ×
        </button>
      </p>
    }

    <section class="panel" aria-labelledby="ri-bench-suites-h">
      <div class="panel__head">
        <h2 id="ri-bench-suites-h">Decision benchmark suites</h2>
        <app-refresh-button [refreshing]="suites().status === 'loading'" (refresh)="loadSuites()" />
      </div>
      <p class="muted small">
        A frozen catalogue of research questions with known precedents, held-out families scored
        separately and no-match controls. A case shown to a real model is retired into the
        regression set; below the minimum of sealed cases the suite needs a new version.
      </p>
      <app-rs-panel-state [state]="suites()" emptyText="No suite." (retry)="loadSuites()" />
      @for (s of suites().data ?? []; track s.suiteKey + s.version) {
        <dl class="kv" [attr.data-testid]="'ri-bench-suite-' + s.suiteKey">
          <dt>Suite</dt>
          <dd>
            <strong>{{ s.suiteKey }}</strong> v{{ s.version }} · frozen {{ s.frozenOn }} ·
            <code>{{ s.digest }}</code>
          </dd>
          <dt>Families</dt>
          <dd>
            {{ s.families }} ({{ s.heldOutFamilies }} held out) · {{ s.controls }} no-match controls
          </dd>
          <dt>Cases</dt>
          <dd>
            {{ s.cases }} —
            @for (v of s.casesByVariant | keyvalue; track v.key) {
              <span class="pill tone-info">{{ v.key }} {{ v.value }}</span>
            }
          </dd>
          <dt>Sealed · retired</dt>
          <dd data-testid="ri-bench-sealed">
            {{ s.sealedCases }} sealed · {{ s.retiredCases }} retired
            {{ s.materialised ? '' : '(not materialised yet — every case counts as sealed)' }}
            @if (s.needsReplenishing) {
              <span class="pill tone-bad" data-testid="ri-bench-replenish"
                >Needs replenishing (below {{ s.minimumSealedCases }} sealed)</span
              >
            }
          </dd>
        </dl>
      }
    </section>

    <section class="panel" aria-labelledby="ri-bench-runs-h">
      <div class="panel__head">
        <h2 id="ri-bench-runs-h">Runs</h2>
        <app-refresh-button [refreshing]="runs().status === 'loading'" (refresh)="loadRuns()" />
      </div>
      <app-rs-panel-state [state]="runs()" emptyText="No benchmark run yet." (retry)="loadRuns()" />
      @if (runs().data; as p) {
        @if (p.data.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-bench-runs">
              <caption class="sr-only">
                Benchmark runs, newest first
              </caption>
              <thead>
                <tr>
                  <th scope="col">Run</th>
                  <th scope="col">Mode · retrieval</th>
                  <th scope="col">Status</th>
                  <th scope="col">Scored</th>
                  <th scope="col">Top five</th>
                  <th scope="col">Exit criteria</th>
                </tr>
              </thead>
              <tbody>
                @for (r of p.data; track r.id) {
                  <tr [attr.data-testid]="'ri-bench-run-' + r.id">
                    <th scope="row">
                      <a [routerLink]="['/research-studio/intelligence/benchmark/runs', r.id]"
                        >#{{ r.id }}</a
                      >
                      {{ r.label }}
                      <div class="muted small">
                        {{ r.startedAtUtc | date: 'd MMM y, HH:mm' }} by {{ r.startedBy }}
                      </div>
                    </th>
                    <td class="small">
                      {{ r.mode }} · {{ r.retrieval }}
                      <div class="muted">
                        <code>{{ r.retrievalVersion }}</code>
                      </div>
                    </td>
                    <td [class]="'tone-' + statusTone(r.status)">
                      {{ r.status }}
                      @if (r.statusReason) {
                        <div class="small muted">{{ r.statusReason }}</div>
                      }
                    </td>
                    <td>{{ r.casesScored }}/{{ r.caseCount }}</td>
                    <td class="small">
                      @if (
                        r.metrics?.casesWithRequired !== undefined &&
                        r.metrics?.casesWithRequired !== null
                      ) {
                        {{ r.metrics!.allRequiredTopFive }}/{{ r.metrics!.casesWithRequired }}
                        <span [attr.data-testid]="'ri-bench-rate-' + r.id"
                          >({{ rateText(r.metrics!.topFiveRate) }})</span
                        >
                      } @else {
                        <span class="muted">—</span>
                      }
                    </td>
                    <td [class]="r.exitCriteriaMet ? 'tone-ok' : 'tone-warn'">
                      {{ r.exitCriteriaMet ? 'met' : 'not met' }}
                    </td>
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
              (click)="page.set(page() - 1); loadRuns()"
            >
              Previous
            </button>
            <span class="small"
              >Page {{ page() }} of {{ pages(p) }} · {{ p.pager.totalItemCount }} runs</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages(p)"
              data-testid="ri-bench-next"
              (click)="page.set(page() + 1); loadRuns()"
            >
              Next
            </button>
          </div>
        }
      }
    </section>

    @if (isAdmin()) {
      <section class="panel" aria-labelledby="ri-bench-start-h" data-testid="ri-bench-start">
        <h2 id="ri-bench-start-h">Start a run (optional)</h2>
        <p class="muted small">
          The worker runs it. One run at a time per organisation. A real-model run is off unless the
          engine enables it, sees only sealed cases, and is charged to an Active mandate.
        </p>
        <div class="filters">
          <label>
            Mode
            <select
              [ngModel]="mode()"
              (ngModelChange)="mode.set($event)"
              data-testid="ri-bench-mode"
            >
              @for (m of modes; track m) {
                <option [value]="m">
                  {{ m === 'offline' ? 'Offline (recorded)' : 'Real model (sealed)' }}
                </option>
              }
            </select>
          </label>
          <label>
            Retrieval
            <select
              [ngModel]="retrieval()"
              (ngModelChange)="retrieval.set($event)"
              data-testid="ri-bench-retrieval"
            >
              @for (m of retrievals; track m) {
                <option [value]="m">
                  {{ m === 'relatedWork' ? 'Related work (RI-8)' : 'Memory search (A2 baseline)' }}
                </option>
              }
            </select>
          </label>
          <label>
            Label (optional)
            <input
              class="input"
              maxlength="64"
              [ngModel]="label()"
              (ngModelChange)="label.set($event)"
              data-testid="ri-bench-label"
            />
          </label>
          @if (mode() === 'realModel') {
            <label>
              Mandate id
              <input
                class="input"
                type="number"
                min="1"
                step="1"
                [ngModel]="mandateId()"
                (ngModelChange)="mandateId.set($event)"
                data-testid="ri-bench-mandate"
              />
            </label>
          }
          <button
            type="button"
            class="btn"
            [disabled]="startProblems().length > 0"
            data-testid="ri-bench-start-open"
            (click)="openStart()"
          >
            Start…
          </button>
        </div>
        @for (p of startProblems(); track p) {
          <p class="small tone-warn">{{ p }}</p>
        }
      </section>
    }

    <section class="panel" aria-labelledby="ri-bench-evals-h">
      <div class="panel__head">
        <h2 id="ri-bench-evals-h">Agent eval cases</h2>
        <app-refresh-button [refreshing]="evals().status === 'loading'" (refresh)="loadEvals()" />
      </div>
      <p class="muted small">
        The agent eval harness the benchmark's Designer action runs through (suite, role and the
        number of checks each case makes).
      </p>
      <app-rs-panel-state [state]="evals()" emptyText="No eval case." (retry)="loadEvals()" />
      @if (evals().data?.length) {
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-bench-evals">
            <caption class="sr-only">
              Agent eval cases
            </caption>
            <thead>
              <tr>
                <th scope="col">Case</th>
                <th scope="col">Suite</th>
                <th scope="col">Role</th>
                <th scope="col">Checks</th>
              </tr>
            </thead>
            <tbody>
              @for (c of evals().data!; track c.id) {
                <tr>
                  <th scope="row" class="clip">
                    <code>{{ c.id }}</code>
                    <div>{{ c.title }}</div>
                  </th>
                  <td>{{ c.suite }}</td>
                  <td>{{ c.role }}</td>
                  <td>{{ c.checks }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <app-confirm-dialog
      [open]="startOpen()"
      title="Start a benchmark run"
      [message]="startMessage()"
      confirmLabel="Start run"
      [loading]="busy()"
      [confirmDisabled]="mode() === 'realModel' && !typedOk()"
      (confirm)="start()"
      (cancelled)="startOpen.set(false)"
    >
      @if (mode() === 'realModel') {
        <app-typed-confirm [word]="typedWord" [(typed)]="typed" />
      }
      @if (startError()) {
        <p class="tone-bad small" role="alert" data-testid="ri-bench-start-error">
          {{ startError() }}
        </p>
      }
    </app-confirm-dialog>
  `,
})
export class RiBenchmarkPageComponent implements OnInit {
  private readonly api = inject(RiJudgmentApiService);
  private readonly agents = inject(RiAgentsApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly modes = BENCHMARK_MODES;
  readonly rateText = rateText;
  readonly retrievals = BENCHMARK_RETRIEVALS;
  readonly statusTone = runStatusTone;
  readonly typedWord = 'SPEND';

  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));
  readonly suites = signal<PanelState<ResearchBenchmarkSuite[]>>(IDLE);
  readonly runs = signal<PanelState<PagedData<ResearchBenchmarkRun>>>(IDLE);
  readonly evals = signal<PanelState<ResearchEvalCase[]>>(IDLE);
  readonly page = signal(1);

  readonly mode = signal<BenchmarkMode>('offline');
  readonly retrieval = signal<BenchmarkRetrieval>('relatedWork');
  readonly label = signal('');
  readonly mandateId = signal<number | null>(null);
  readonly typed = signal('');
  readonly startOpen = signal(false);
  readonly busy = signal(false);
  readonly startError = signal<string | null>(null);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly request = computed<StartBenchmarkRunRequest>(() => {
    const id = Number(this.mandateId());
    return {
      mode: this.mode(),
      retrieval: this.retrieval(),
      label: this.label().trim() || null,
      mandateId: this.mode() === 'realModel' && Number.isInteger(id) && id > 0 ? id : null,
    };
  });
  readonly startProblems = computed(() => startRunProblems(this.request()));
  readonly typedOk = computed(() => typedMatches(this.typed(), this.typedWord));
  readonly startMessage = computed(() =>
    this.mode() === 'realModel'
      ? `A real-model run asks the organisation's model every sealed case, charged to mandate #${this.request().mandateId}. Each answered case is retired into the regression set.`
      : 'An offline run replays the recorded responses through the harness: no network, no spend.',
  );

  ngOnInit(): void {
    this.loadSuites();
    this.loadRuns();
    this.loadEvals();
    if (this.activity) {
      const sub = this.activity.changes('judgment').subscribe(() => {
        this.loadRuns(true);
        this.loadSuites(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }

  loadSuites(quiet = false): void {
    this.read(this.api.benchmarkSuites(), this.suites, 'The suites could not be read.', quiet);
  }

  loadRuns(quiet = false): void {
    this.read(
      this.api.benchmarkRuns({ currentPage: this.page(), itemCountPerPage: PAGE }),
      this.runs,
      'The benchmark runs could not be read.',
      quiet,
      (d) => !(d as PagedData<unknown>).data?.length,
    );
  }

  loadEvals(): void {
    this.read(this.agents.evalCases(), this.evals, 'The eval cases could not be read.', false);
  }

  private read<T>(
    call: Observable<ResponseData<T>>,
    target: WritableSignal<PanelState<T>>,
    fallback: string,
    quiet: boolean,
    isEmpty?: (d: T) => boolean,
  ): void {
    if (!quiet || !target().data) target.set(LOADING);
    call.subscribe({
      next: (r) => {
        const s = envelopeState(r, fallback, isEmpty);
        if (quiet && s.status !== 'ready' && target().data) return;
        target.set(s);
      },
      error: (e: unknown) => {
        if (quiet && target().data) return;
        target.set(failureState(e, fallback));
      },
    });
  }

  openStart(): void {
    if (this.startProblems().length) return;
    this.typed.set('');
    this.startError.set(null);
    this.startOpen.set(true);
  }

  start(): void {
    if (this.startProblems().length || (this.mode() === 'realModel' && !this.typedOk())) return;
    this.busy.set(true);
    this.startError.set(null);
    this.api.startBenchmarkRun(this.request()).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.startOpen.set(false);
          this.notice.set({ tone: 'warn', text: r.message ?? 'Sent for a second approver.' });
          return;
        }
        if (!r.status) {
          this.startError.set(r.message ?? 'The run was refused.');
          return;
        }
        this.startOpen.set(false);
        this.notice.set({ tone: 'ok', text: `Benchmark run #${r.data} queued.` });
        this.page.set(1);
        this.loadRuns(true);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.startError.set(writeFailure(e, 'The run was refused.').message);
      },
    });
  }
}
