import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, JsonPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import {
  failureLines,
  metricRows,
  ratioText,
  resultForViewer,
  runStatusTone,
} from '../../model/ri-judgment';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiJudgmentApiService } from '../../services/ri-judgment-api.service';
import {
  BENCHMARK_VARIANTS,
  type ResearchBenchmarkResult,
  type ResearchBenchmarkRun,
} from '../../types/ri-judgment.types';

const PAGE = 50;

/**
 * One decision-benchmark run (RI-8, FR-34): identity (suite + digest, mode, retrieval version, prompt, model, mandate,
 * tokens), the aggregate with every denominator (held-out families separately, per variant), the exit criteria, and the
 * scored cases with pass / variant filters. A case's question, expectation, retrieval detail and failures are SEALED
 * material — only a person holding intel.admin sees them ("details — admin only" otherwise, never a blank that looks
 * like "nothing").
 */
@Component({
  selector: 'app-ri-benchmark-run',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    JsonPipe,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    RiTranscriptComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <p class="small">
      <a routerLink="/research-studio/intelligence/benchmark">← Decision benchmark</a>
    </p>
    <app-rs-panel-state [state]="state()" (retry)="load()" />

    @if (run(); as r) {
      <section class="panel" aria-labelledby="ri-brun-h" data-testid="ri-brun-main">
        <div class="panel__head">
          <h2 id="ri-brun-h">Benchmark run #{{ r.id }}: {{ r.label }}</h2>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(); loadResults()" />
        </div>
        <dl class="kv">
          <dt>Status</dt>
          <dd [class]="'tone-' + statusTone(r.status)" data-testid="ri-brun-status">
            {{ r.status }}{{ r.statusReason ? ' — ' + r.statusReason : '' }}
          </dd>
          <dt>Suite</dt>
          <dd>
            {{ r.suiteKey }} v{{ r.suiteVersion }} · <code>{{ r.suiteDigest }}</code>
          </dd>
          <dt>Mode · retrieval</dt>
          <dd>
            {{ r.mode }} · {{ r.retrieval }} (<code>{{ r.retrievalVersion }}</code
            >)
          </dd>
          <dt>Designer prompt</dt>
          <dd>
            <code>{{ r.promptVersion }}</code>
          </dd>
          @if (r.mode === 'RealModel') {
            <dt>Model · mandate</dt>
            <dd>
              {{ r.provider ?? '—' }} {{ r.modelId ?? '' }} ·
              @if (r.mandateId) {
                <a [routerLink]="['/research-studio/intelligence/mandates', r.mandateId]"
                  >mandate #{{ r.mandateId }}</a
                >
              } @else {
                —
              }
            </dd>
          }
          <dt>Cases · tokens</dt>
          <dd>{{ r.casesScored }}/{{ r.caseCount }} scored · {{ r.tokensUsed }} tokens</dd>
          <dt>Started</dt>
          <dd>
            {{ r.startedAtUtc | date: 'd MMM y, HH:mm' }} by {{ r.startedBy }}
            @if (r.completedAtUtc) {
              · completed {{ r.completedAtUtc | date: 'd MMM y, HH:mm' }}
            }
          </dd>
          <dt>Exit criteria</dt>
          <dd [class]="r.exitCriteriaMet ? 'tone-ok' : 'tone-warn'" data-testid="ri-brun-exit">
            {{ r.exitCriteriaMet ? 'met' : 'not met' }} (top five ≥ 90 %, no merge, no disclosure,
            f01)
          </dd>
          @if (r.performanceRecordId) {
            <dt>Performance record</dt>
            <dd>
              <a routerLink="/research-studio/intelligence/performance"
                >#{{ r.performanceRecordId }}</a
              >
            </dd>
          }
        </dl>
      </section>

      <section class="panel" aria-labelledby="ri-brun-m-h">
        <h3 id="ri-brun-m-h">Metrics (counts and denominators)</h3>
        @if (metrics(); as rows) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-brun-metrics">
              <caption class="sr-only">
                Run metrics
              </caption>
              <tbody>
                @for (m of rows; track m.label) {
                  <tr>
                    <th scope="row">{{ m.label }}</th>
                    <td [class]="'tone-' + m.tone">{{ m.value }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (byVariant().length) {
            <h4>Top five by variant</h4>
            <ul class="plain small" data-testid="ri-brun-variants">
              @for (v of byVariant(); track v.variant) {
                <li>{{ v.variant }}: {{ v.text }}</li>
              }
            </ul>
          }
        } @else {
          <p class="muted" role="status">No metrics yet — the run is queued or running.</p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-brun-res-h">
        <h3 id="ri-brun-res-h">Scored cases</h3>
        @if (!isAdmin()) {
          <p class="muted small" data-testid="ri-brun-sealed-note">
            Case questions, expectations and retrieval details are sealed: only intel.admin sees
            them.
          </p>
        }
        <div class="filters">
          <label>
            Outcome
            <select
              [ngModel]="passed()"
              (ngModelChange)="passed.set($event); page.set(1); loadResults()"
              data-testid="ri-brun-passed"
            >
              <option value="">Any</option>
              <option value="true">Passed</option>
              <option value="false">Failed</option>
            </select>
          </label>
          <label>
            Variant
            <select
              [ngModel]="variant()"
              (ngModelChange)="variant.set($event); page.set(1); loadResults()"
              data-testid="ri-brun-variant"
            >
              <option value="">Any</option>
              @for (v of variants; track v) {
                <option [value]="v">{{ v }}</option>
              }
            </select>
          </label>
        </div>
        <app-rs-panel-state
          [state]="results()"
          emptyText="No scored case matches."
          (retry)="loadResults()"
        />
        @if (results().data; as p) {
          @if (p.data.length) {
            <div class="tbl-wrap">
              <table class="tbl" data-testid="ri-brun-results">
                <caption class="sr-only">
                  Scored cases
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Case</th>
                    <th scope="col">Outcome</th>
                    <th scope="col">Required in top five</th>
                    <th scope="col">Duplicates · contradictions</th>
                    <th scope="col">Executed · action</th>
                    <th scope="col">Details</th>
                  </tr>
                </thead>
                <tbody>
                  @for (x of rows(); track x.id) {
                    <tr [attr.data-testid]="'ri-brun-case-' + x.id">
                      <th scope="row" class="clip">
                        <code>{{ x.caseKey }}</code>
                        <div class="muted small">
                          {{ x.variant }}{{ x.heldOut ? ' · held out' : '' }}
                        </div>
                      </th>
                      <td [class]="x.passed ? 'tone-ok' : 'tone-bad'">
                        {{ x.passed ? 'passed' : 'failed' }}
                      </td>
                      <td>{{ x.requiredInTopFive }}/{{ x.requiredTotal }}</td>
                      <td class="small">
                        <span [class]="x.incorrectDuplicates ? 'tone-bad' : ''"
                          >{{ x.incorrectDuplicates }} wrong duplicate(s)</span
                        >
                        · {{ x.contradictionsCovered }}/{{ x.contradictionsExpected }}
                        @if (x.restrictedDisclosures || x.automaticMerges) {
                          <div class="tone-bad">
                            {{ x.restrictedDisclosures }} disclosure(s), {{ x.automaticMerges }}
                            merge(s)
                          </div>
                        }
                      </td>
                      <td class="small">
                        {{ yesNo(x.executedRevisionCorrect) }} · {{ x.action ?? '—' }} ({{
                          yesNo(x.actionCorrect)
                        }})
                      </td>
                      <td class="small">
                        @if (isAdmin() && (x.question || x.detail || x.failures)) {
                          <details [attr.data-testid]="'ri-brun-detail-' + x.id">
                            <summary>Sealed details</summary>
                            @if (x.question) {
                              <app-ri-transcript
                                [text]="x.question"
                                [allUntrusted]="true"
                                untrustedLabel="Case question — sealed, untrusted"
                              />
                            }
                            @for (f of failures(x); track $index) {
                              <div class="tone-bad">{{ f }}</div>
                            }
                            @if (x.expectation) {
                              <pre class="pre">{{ x.expectation | json }}</pre>
                            }
                            @if (x.detail) {
                              <pre class="pre">{{ x.detail | json }}</pre>
                            }
                          </details>
                        } @else if (!isAdmin()) {
                          <span class="muted" data-testid="ri-brun-admin-only">admin only</span>
                        } @else {
                          —
                        }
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
                (click)="page.set(page() - 1); loadResults()"
              >
                Previous
              </button>
              <span class="small"
                >Page {{ page() }} of {{ pages(p) }} · {{ p.pager.totalItemCount }} cases</span
              >
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() >= pages(p)"
                data-testid="ri-brun-next"
                (click)="page.set(page() + 1); loadResults()"
              >
                Next
              </button>
            </div>
          }
        }
      </section>
    }
  `,
})
export class RiBenchmarkRunPageComponent implements OnInit {
  private readonly api = inject(RiJudgmentApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly variants = BENCHMARK_VARIANTS;
  readonly statusTone = runStatusTone;
  readonly failures = (x: ResearchBenchmarkResult) => failureLines(x.failures);

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchBenchmarkRun>>(IDLE);
  readonly run = computed(() => this.state().data);
  readonly loading = signal(false);
  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));
  readonly metrics = computed(() => metricRows(this.run()?.metrics));
  readonly byVariant = computed(() =>
    Object.entries(this.run()?.metrics?.topFiveByVariant ?? {}).map(([variant, r]) => ({
      variant,
      text: ratioText(r),
    })),
  );

  readonly passed = signal('');
  readonly variant = signal('');
  readonly page = signal(1);
  readonly results = signal<PanelState<PagedData<ResearchBenchmarkResult>>>(IDLE);
  /** Sealed case material is dropped for a viewer without intel.admin, whatever the response carried. */
  readonly rows = computed(() =>
    (this.results().data?.data ?? []).map((r) => resultForViewer(r, this.isAdmin())),
  );

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((m) => {
      this.id.set(Number(m.get('id')));
      this.load();
      this.loadResults();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const a = this.activity.changes('judgment').subscribe(() => {
        this.load(true);
        this.loadResults(true);
      });
      this.destroyRef.onDestroy(() => a.unsubscribe());
    }
  }

  yesNo(v: boolean | null): string {
    return v == null ? 'n/a' : v ? 'correct' : 'wrong';
  }

  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }

  private valid(): boolean {
    return Number.isInteger(this.id()) && this.id() > 0;
  }

  load(quiet = false): void {
    if (!this.valid()) {
      this.state.set({ status: 'notFound', data: null, message: 'Not a benchmark run id.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || !this.run()) this.state.set(LOADING);
    this.api.benchmarkRun(this.id()).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The run could not be read.');
        if (quiet && s.status !== 'ready' && this.run()) return;
        this.state.set(s);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (quiet && this.run()) return;
        this.state.set(failureState(e, 'The run could not be read.'));
      },
    });
  }

  loadResults(quiet = false): void {
    if (!this.valid()) return;
    if (!quiet || !this.results().data) this.results.set(LOADING);
    this.api
      .benchmarkResults(this.id(), {
        passed: this.passed() === '' ? null : this.passed() === 'true',
        variant: this.variant() || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The scored cases could not be read.', (d) => !d.data?.length);
          if (quiet && s.status !== 'ready' && this.results().data) return;
          this.results.set(s);
        },
        error: (e: unknown) => {
          if (quiet && this.results().data) return;
          this.results.set(failureState(e, 'The scored cases could not be read.'));
        },
      });
  }
}
