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
import { KeyValuePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';

import type { PagedData, ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  ofTotal,
  shortSha,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  TypedConfirmComponent,
  typedMatches,
} from '@shared/components/typed-confirm/typed-confirm.component';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { RiRefComponent, RiStaleComponent } from '../../components/ri-kit';
import { rateText, ratioText, startRunProblems } from '../../model/ri-judgment';
import { INTEL } from '../../model/ri-links';
import { readInt, readStr, showingText, writeQuery } from '../../model/ri-url';
import {
  TOP_FIVE_BAR_PCT,
  exitState,
  modeWords,
  retrievalWords,
  runDuration,
  runState,
  topFivePct,
  variantWords,
} from '../../model/ri-view-benchmark';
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
 * Page anatomy: research-ui-kit §3 (shell, KPI strip with one as-of, one Refresh for every read).
 */
@Component({
  selector: 'app-ri-benchmark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    KeyValuePipe,
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiRefComponent,
    RiStaleComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .sections {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .trend {
        display: flex;
        align-items: flex-end;
        gap: 6px;
        padding: 0 4px;
        margin: 0 0 8px;
        overflow-x: auto;
      }
      .trend__col {
        flex: 0 0 auto;
        width: 34px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        font-size: 10.5px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .trend__track {
        position: relative;
        display: flex;
        align-items: flex-end;
        justify-content: center;
        width: 100%;
        height: 64px;
        border-bottom: 1px solid var(--rk-hairline-strong);
      }
      /* The 90 % plan-default bar, drawn in every column so it reads as one dashed line. */
      .trend__track::after {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        bottom: 90%;
        border-top: 1px dashed var(--rk-tone-warn);
      }
      .trend__fill {
        width: 14px;
        border-radius: 3px 3px 0 0;
        background: var(--rk-tone-info);
      }
      .trend__fill.below {
        background: var(--rk-tone-warn);
      }
      .trend__none {
        width: 14px;
        border-top: 2px dashed var(--rk-hairline-strong);
      }
      .trend__col a {
        color: var(--accent);
        text-decoration: none;
      }
      .caption {
        margin: 0 0 8px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        padding: 8px 14px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .pager .count {
        margin-right: auto;
        font-variant-numeric: tabular-nums;
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 8px 12px;
      }
      .filters label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12px;
        min-width: 0;
      }
      .needs {
        margin: 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .notice-link {
        margin-left: 6px;
        color: var(--accent);
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · Decision benchmark"
      title="Decision benchmark"
      [kpis]="kpis()"
      kpiLabel="Benchmark at a glance"
      [asOf]="readAt()"
      source="benchmark/suites · benchmark/runs · evals/cases"
      testId="ri-benchmark-summary"
    >
      <ng-container rkStatus>
        @if (latestCompleted(); as l) {
          <rk-chip [state]="exitState(l)" [hint]="'Latest completed run #' + l.id" />
        }
        @if (replenishCount() > 0) {
          <rk-chip tone="bad" label="Needs replenishing" />
        }
      </ng-container>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="refreshing()" (refresh)="loadAll(true)" />
      </ng-container>
      <p rkLede class="lede">
        Is related-work retrieval good enough (top five ≥ {{ bar }} % — a plan default — with no
        merge and no disclosure), and is the suite still trustworthy? Runs on its own schedule;
        starting one is an optional intel.admin override.
      </p>

      <ng-container rkNotice>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="loadAll(true)" />
        @if (notice(); as n) {
          <p
            class="notice"
            [class]="'notice notice--' + n.tone"
            [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
            data-testid="ri-benchmark-notice"
          >
            <span
              >{{ n.text }}
              @if (n.runId) {
                <a
                  class="notice-link"
                  [routerLink]="[intel, 'benchmark', 'runs', n.runId]"
                  data-testid="ri-benchmark-notice-link"
                  >Open run #{{ n.runId }}</a
                >
              }
            </span>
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
      </ng-container>

      <div class="sections">
        <rk-section
          title="Suites"
          [count]="suites().data?.length ?? null"
          countNoun="suites"
          hint="A frozen catalogue of questions with known precedents; held-out families are scored separately. A case shown to a real model is retired; below the sealed minimum a suite needs a new version."
          [tone]="replenishCount() > 0 ? 'bad' : null"
          [flush]="!!suites().data?.length"
        >
          @if (suites().status === 'loading') {
            <rk-skeleton shape="table" [count]="2" label="Loading the suites…" />
          } @else {
            <rk-state
              [panel]="suites()"
              [compact]="true"
              emptyText="No suite is frozen yet — the engine freezes one with the benchmark catalogue."
              (retry)="loadSuites()"
            />
          }
          @if (suites().data?.length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Suites table">
              <table class="rk-table">
                <caption class="sr-only"> Decision benchmark suites </caption>
                <thead>
                  <tr>
                    <th scope="col">Suite</th>
                    <th scope="col">Frozen on</th>
                    <th scope="col">Digest</th>
                    <th scope="col">Families</th>
                    <th scope="col" class="num">No-match controls</th>
                    <th scope="col" class="num">Cases</th>
                    <th scope="col">Cases by variant</th>
                    <th scope="col">Sealed · retired</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  @for (s of suites().data!; track s.suiteKey + s.version) {
                    <tr [attr.data-testid]="'ri-bench-suite-' + s.suiteKey">
                      <th scope="row">
                        <strong>{{ s.suiteKey }}</strong> v{{ s.version }}
                      </th>
                      <td>{{ s.frozenOn }}</td>
                      <td>
                        <rk-chip
                          kind="fact"
                          key="sha"
                          [label]="sha(s.digest)"
                          [mono]="true"
                          [hint]="s.digest"
                          size="sm"
                        />
                      </td>
                      <td>{{ s.families }} ({{ s.heldOutFamilies }} held out)</td>
                      <td class="num" [attr.data-testid]="'ri-bench-controls-' + s.suiteKey">
                        {{ num(s.controls) }}
                      </td>
                      <td class="num">{{ num(s.cases) }}</td>
                      <td>
                        <span class="chips">
                          @for (v of s.casesByVariant | keyvalue; track v.key) {
                            <rk-chip
                              kind="count"
                              [label]="variantWords(v.key) + ' ' + v.value"
                              [hint]="v.key"
                              size="sm"
                            />
                          }
                        </span>
                      </td>
                      <td data-testid="ri-bench-sealed">
                        {{ s.sealedCases }} sealed · {{ s.retiredCases }} retired
                        <div class="sub">
                          {{ ofTotal(s.sealedCases, s.cases) }} cases · minimum
                          {{ s.minimumSealedCases }} sealed
                        </div>
                      </td>
                      <td>
                        @if (s.needsReplenishing) {
                          <span data-testid="ri-bench-replenish"
                            ><rk-chip
                              tone="bad"
                              size="sm"
                              [label]="
                                'Needs replenishing (below ' + s.minimumSealedCases + ' sealed)'
                              "
                          /></span>
                        } @else if (!s.materialised) {
                          <rk-chip
                            tone="neutral"
                            size="sm"
                            label="Not materialised yet"
                            hint="Every case still counts as sealed."
                          />
                        } @else {
                          <rk-chip tone="ok" size="sm" label="Sealed minimum met" />
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </rk-section>

        <rk-section
          title="Runs"
          [count]="runs().data?.pager?.totalItemCount ?? null"
          countNoun="runs"
          hint="Newest first. Every figure keeps its denominator; open a run for its scored cases."
          [flush]="!!runs().data?.data?.length"
        >
          <label rkToolbar class="small">
            Suite
            <select
              class="input"
              [ngModel]="suite()"
              (ngModelChange)="setSuite($event)"
              data-testid="ri-bench-suite"
            >
              <option value="">Every suite</option>
              @for (k of suiteKeys(); track k) {
                <option [value]="k">{{ k }}</option>
              }
              @if (suite() && !suiteKeys().includes(suite())) {
                <option [value]="suite()">{{ suite() }}</option>
              }
            </select>
          </label>
          @if (runs().status === 'loading') {
            <rk-skeleton shape="table" [count]="4" label="Loading the runs…" />
          } @else {
            <rk-state
              [panel]="runs()"
              [compact]="true"
              emptyText="No benchmark run yet — the worker records one per scheduled or started run."
              (retry)="loadRuns()"
            />
          }
          @if (runs().data; as p) {
            @if (p.data.length) {
              <div style="padding: 10px 14px 0">
                <p class="caption" id="ri-bench-trend-cap">
                  Top-five rate per run (%), these {{ p.data.length }} runs{{
                    suite() ? ' of ' + suite() : ''
                  }}, oldest left. Dashed line: {{ bar }} % (plan default). A run without a rate is
                  a dashed stub, not 0.
                </p>
                <div
                  class="trend"
                  role="group"
                  aria-labelledby="ri-bench-trend-cap"
                  data-testid="ri-bench-trend"
                >
                  @for (t of trend(); track t.id) {
                    <span class="trend__col" [attr.title]="'Run #' + t.id + ': ' + t.text">
                      <span class="trend__val">{{ t.pct ?? '—' }}</span>
                      <span class="trend__track">
                        @if (t.pct !== null) {
                          <span
                            class="trend__fill"
                            [class.below]="t.pct < bar"
                            [style.height.%]="t.pct"
                          ></span>
                        } @else {
                          <span class="trend__none"></span>
                        }
                      </span>
                      <a [routerLink]="[intel, 'benchmark', 'runs', t.id]">#{{ t.id }}</a>
                    </span>
                  }
                </div>
              </div>
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Benchmark runs table"
              >
                <table class="rk-table" data-testid="ri-bench-runs">
                  <caption class="sr-only"> Benchmark runs, newest first </caption>
                  <thead>
                    <tr>
                      <th scope="col">Run</th>
                      <th scope="col">Suite</th>
                      <th scope="col">Mode · retrieval</th>
                      <th scope="col">Status</th>
                      <th scope="col" class="num">Scored</th>
                      <th scope="col">Top five (all required)</th>
                      <th scope="col">Held-out top five</th>
                      <th scope="col">Exit criteria</th>
                      <th scope="col" class="num">Tokens</th>
                      <th scope="col">Model · mandate</th>
                      <th scope="col">Started (UTC)</th>
                      <th scope="col">Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of p.data; track r.id) {
                      <tr [attr.data-testid]="'ri-bench-run-' + r.id">
                        <th scope="row">
                          <a [routerLink]="[intel, 'benchmark', 'runs', r.id]">#{{ r.id }}</a>
                          {{ r.label }}
                          <div class="sub">
                            prompt <code>{{ r.promptVersion }}</code>
                          </div>
                        </th>
                        <td>
                          {{ r.suiteKey }} v{{ r.suiteVersion }}
                          <div class="sub">
                            <code [attr.title]="r.suiteDigest">{{ sha(r.suiteDigest) }}</code>
                          </div>
                        </td>
                        <td>
                          {{ modeWords(r.mode) }}
                          <div class="sub">
                            {{ retrievalWords(r.retrieval) }} ·
                            <code>{{ r.retrievalVersion }}</code>
                          </div>
                        </td>
                        <td>
                          <rk-chip [state]="runState(r.status)" size="sm" [hint]="r.status" />
                          @if (r.statusReason) {
                            <div class="sub">{{ r.statusReason }}</div>
                          }
                        </td>
                        <td class="num">{{ ofTotal(r.casesScored, r.caseCount) }}</td>
                        <td>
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
                        <td>
                          @if (r.metrics?.heldOutTopFive) {
                            {{ ratioText(r.metrics!.heldOutTopFive) }}
                          } @else {
                            <span class="muted">—</span>
                          }
                        </td>
                        <td><rk-chip [state]="exitState(r)" size="sm" /></td>
                        <td class="num">{{ num(r.tokensUsed) }}</td>
                        <td>
                          @if (r.provider || r.modelId) {
                            {{ r.provider ?? '' }} {{ r.modelId ?? '' }}
                          } @else {
                            <span class="muted">no model (offline)</span>
                          }
                          @if (r.mandateId) {
                            <div class="sub">
                              <app-ri-ref kind="mandate" [id]="r.mandateId" />
                            </div>
                          }
                        </td>
                        <td>
                          {{ stamp(r.startedAtUtc) }}
                          <div class="sub">by {{ r.startedBy }}</div>
                        </td>
                        <td>{{ runDuration(r) ?? 'still running' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <nav class="pager" aria-label="Benchmark run pages">
                <span class="count" aria-live="polite">{{
                  showing(p.data.length, p.pager.totalItemCount)
                }}</span>
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="page() <= 1"
                  (click)="goPage(page() - 1)"
                >
                  Previous
                </button>
                <span>Page {{ page() }} of {{ pages(p) }} · {{ p.pager.totalItemCount }} runs</span>
                <button
                  type="button"
                  class="btn btn-sm"
                  [disabled]="page() >= pages(p)"
                  data-testid="ri-bench-next"
                  (click)="goPage(page() + 1)"
                >
                  Next
                </button>
              </nav>
            }
          }
        </rk-section>

        @if (isAdmin()) {
          <div data-testid="ri-bench-start">
            <rk-section
              title="Start a run (optional)"
              hint="The worker runs it; one run at a time per organisation. A real-model run is off unless the engine enables it, sees only sealed cases and is charged to an Active mandate (typed SPEND)."
            >
              <div class="filters">
                <label>
                  Mode
                  <select
                    class="input"
                    [ngModel]="mode()"
                    (ngModelChange)="mode.set($event)"
                    data-testid="ri-bench-mode"
                  >
                    @for (m of modes; track m) {
                      <option [value]="m">{{ modeWords(m) }}</option>
                    }
                  </select>
                </label>
                <label>
                  Retrieval
                  <select
                    class="input"
                    [ngModel]="retrieval()"
                    (ngModelChange)="retrieval.set($event)"
                    data-testid="ri-bench-retrieval"
                  >
                    @for (m of retrievals; track m) {
                      <option [value]="m">{{ retrievalWords(m) }}</option>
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
                    Mandate id (charged)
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
                  @if (request().mandateId) {
                    <app-ri-ref kind="mandate" [id]="request().mandateId" />
                  }
                }
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  [disabled]="startProblems().length > 0 || busy()"
                  data-testid="ri-bench-start-open"
                  (click)="openStart()"
                >
                  Start…
                </button>
              </div>
              @for (pr of startProblems(); track pr) {
                <p class="small tone-warn">{{ pr }}</p>
              }
            </rk-section>
          </div>
        } @else {
          <rk-section title="Start a run (optional)">
            <p class="needs" data-testid="ri-bench-start-needs">
              Runs come on their own schedule. Starting one by hand is an optional override that
              needs
              <code>intel.admin</code>.
            </p>
          </rk-section>
        }

        <rk-section
          title="Agent eval cases"
          [count]="evalRows().length"
          countNoun="cases"
          hint="The agent eval harness the benchmark's Designer action runs through: suite, role and how many checks each case makes."
          [flush]="!!evals().data?.length"
        >
          @if (evals().data?.length) {
            <div rkToolbar class="filters">
              <label>
                Suite
                <select
                  class="input"
                  [ngModel]="evalSuite()"
                  (ngModelChange)="evalSuite.set($event)"
                  data-testid="ri-bench-eval-suite"
                >
                  <option value="">Every suite</option>
                  @for (s of evalSuites(); track s) {
                    <option [value]="s">{{ s }}</option>
                  }
                </select>
              </label>
              <label>
                Role
                <select
                  class="input"
                  [ngModel]="evalRole()"
                  (ngModelChange)="evalRole.set($event)"
                  data-testid="ri-bench-eval-role"
                >
                  <option value="">Every role</option>
                  @for (s of evalRoles(); track s) {
                    <option [value]="s">{{ s }}</option>
                  }
                </select>
              </label>
            </div>
          }
          @if (evals().status === 'loading') {
            <rk-skeleton shape="table" [count]="3" label="Loading the eval cases…" />
          } @else {
            <rk-state
              [panel]="evals()"
              [compact]="true"
              emptyText="No eval case. The harness catalogue ships with the engine."
              (retry)="loadEvals()"
            />
          }
          @if (evals().data?.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Agent eval cases table"
            >
              <table class="rk-table" data-testid="ri-bench-evals">
                <caption class="sr-only">
                  Agent eval cases ({{ evalRows().length }} of {{ evals().data!.length }} shown)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Case</th>
                    <th scope="col">Title</th>
                    <th scope="col">Suite</th>
                    <th scope="col">Role</th>
                    <th scope="col" class="num">Checks</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of evalRows(); track c.id) {
                    <tr>
                      <th scope="row"
                        ><code>{{ c.id }}</code></th
                      >
                      <td class="rk-wrap">{{ c.title }}</td>
                      <td>{{ c.suite }}</td>
                      <td>
                        <a [routerLink]="[intel, 'agents']" [queryParams]="{ role: c.role }">{{
                          c.role
                        }}</a>
                      </td>
                      <td class="num">{{ c.checks }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="5" class="muted">No case matches the filters.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </rk-section>
      </div>
    </rk-page-shell>

    <app-confirm-dialog
      [open]="startOpen()"
      title="Start a benchmark run"
      [message]="startMessage()"
      confirmLabel="Start run"
      [loading]="busy()"
      [confirmVariant]="mode() === 'realModel' ? 'destructive' : 'primary'"
      [confirmDisabled]="mode() === 'realModel' && !typedOk()"
      (confirm)="start()"
      (cancelled)="startOpen.set(false)"
    >
      <dl class="small">
        <dt><strong>What changes</strong></dt>
        <dd>
          A {{ modeWords(mode()) }} run of {{ retrievalWords(retrieval()) }} is queued
          {{ label().trim() ? '(“' + label().trim() + '”)' : '' }}.
        </dd>
        <dt><strong>What does not change</strong></dt>
        <dd>No finding, question or strategy; the scheduled runs go on as before.</dd>
        <dt><strong>Undo</strong></dt>
        <dd>
          {{
            mode() === 'realModel'
              ? 'Cannot be undone: tokens are spent and each answered case is retired.'
              : 'Nothing to undo — an offline run spends nothing.'
          }}
        </dd>
      </dl>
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
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly bar = TOP_FIVE_BAR_PCT;
  readonly modes = BENCHMARK_MODES;
  readonly retrievals = BENCHMARK_RETRIEVALS;
  readonly rateText = rateText;
  readonly ratioText = ratioText;
  readonly runState = runState;
  readonly exitState = exitState;
  readonly modeWords = modeWords;
  readonly retrievalWords = retrievalWords;
  readonly variantWords = variantWords;
  readonly runDuration = runDuration;
  readonly num = num;
  readonly ofTotal = ofTotal;
  readonly typedWord = 'SPEND';

  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));
  readonly suites = signal<PanelState<ResearchBenchmarkSuite[]>>(IDLE);
  readonly runs = signal<PanelState<PagedData<ResearchBenchmarkRun>>>(IDLE);
  readonly evals = signal<PanelState<ResearchEvalCase[]>>(IDLE);
  readonly page = signal(1);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  private readonly inFlight = signal(0);
  readonly refreshing = computed(() => this.inFlight() > 0);

  readonly evalSuite = signal('');
  readonly evalRole = signal('');
  readonly evalSuites = computed(() => [...new Set((this.evals().data ?? []).map((c) => c.suite))]);
  readonly evalRoles = computed(() => [...new Set((this.evals().data ?? []).map((c) => c.role))]);
  readonly evalRows = computed(() =>
    (this.evals().data ?? []).filter(
      (c) =>
        (!this.evalSuite() || c.suite === this.evalSuite()) &&
        (!this.evalRole() || c.role === this.evalRole()),
    ),
  );

  readonly mode = signal<BenchmarkMode>('offline');
  readonly retrieval = signal<BenchmarkRetrieval>('relatedWork');
  readonly label = signal('');
  readonly mandateId = signal<number | null>(null);
  readonly typed = signal('');
  readonly startOpen = signal(false);
  readonly busy = signal(false);
  readonly startError = signal<string | null>(null);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string; runId?: number } | null>(
    null,
  );

  /** Engine gaps/ri: the suite the runs are filtered to (`?suite=`; '' = every suite). */
  readonly suite = signal('');
  readonly suiteKeys = computed(() => [
    ...new Set((this.suites().data ?? []).map((s) => s.suiteKey)),
  ]);
  /**
   * The newest COMPLETED run of the selected suite (or of any suite), read from the engine on its own
   * (`status=Completed&itemCountPerPage=1`) — never the first completed row on the page shown.
   */
  readonly latest = signal<PanelState<PagedData<ResearchBenchmarkRun>>>(IDLE);
  readonly latestCompleted = computed(() => this.latest().data?.data?.[0] ?? null);
  readonly replenishCount = computed(
    () => (this.suites().data ?? []).filter((s) => s.needsReplenishing).length,
  );

  /** The runs on this page oldest → newest, with their top-five rate (null = not recorded). */
  readonly trend = computed(() =>
    [...(this.runs().data?.data ?? [])].reverse().map((r) => ({
      id: r.id,
      pct: topFivePct(r),
      text: rateText(r.metrics?.topFiveRate),
    })),
  );

  readonly kpis = computed<RkKpi[]>(() => {
    const l = this.latestCompleted();
    const m = l?.metrics ?? null;
    const suites = this.suites().data ?? [];
    const sealed = suites.reduce((n, s) => n + s.sealedCases, 0);
    const minimum = suites.reduce((n, s) => n + s.minimumSealedCases, 0);
    const total = this.runs().data?.pager?.totalItemCount ?? null;
    const scope = this.suite() ? `suite ${this.suite()}` : 'any suite';
    const of = l
      ? `run #${l.id} · ${scope}`
      : this.latest().data
        ? `no completed run · ${scope}`
        : 'not read';
    return [
      {
        label: 'Latest top five',
        value:
          m && m.casesWithRequired != null
            ? `${m.allRequiredTopFive ?? 0}/${m.casesWithRequired}`
            : null,
        caption: m ? `${rateText(m.topFiveRate)} · ${of}` : of,
        tone: m?.topFiveRate != null && m.topFiveRate * 100 < this.bar ? 'warn' : undefined,
        testId: 'ri-bench-kpi-topfive',
      },
      {
        label: 'Held-out top five',
        value: m?.heldOutTopFive ? ratioText(m.heldOutTopFive) : null,
        caption: `held-out families · ${of}`,
      },
      {
        label: 'Restricted disclosures',
        value: m?.restrictedDisclosures ?? null,
        unit: 'cases',
        caption: `must be 0 · ${of}`,
        tone: m?.restrictedDisclosures ? 'bad' : undefined,
      },
      {
        label: 'Automatic merges',
        value: m?.automaticMerges ?? null,
        unit: 'cases',
        caption: `must be 0 · ${of}`,
        tone: m?.automaticMerges ? 'bad' : undefined,
      },
      {
        label: 'Sealed cases',
        value: suites.length ? num(sealed) : null,
        caption: suites.length
          ? `minimum ${num(minimum)} over ${suites.length} ${suites.length === 1 ? 'suite' : 'suites'}`
          : 'no suite read',
        tone: this.replenishCount() > 0 ? 'bad' : undefined,
      },
      {
        label: 'Runs',
        value: total,
        unit: total === 1 ? 'run' : 'runs',
        caption: this.suite() ? `of suite ${this.suite()}, every page` : 'recorded, every page',
      },
    ];
  });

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
    this.page.set(readInt(this.route.snapshot.queryParams, 'page', 1) ?? 1);
    this.suite.set(readStr(this.route.snapshot.queryParams, 'suite').slice(0, 120));
    this.loadAll();
    if (this.activity) {
      const sub = this.activity.changes('judgment').subscribe(() => {
        this.loadRuns(true);
        this.loadLatest(true);
        this.loadSuites(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  sha(v: string): string {
    return shortSha(v);
  }

  showing(shown: number, total: number): string {
    return showingText(this.page(), PAGE, shown, total);
  }

  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }

  goPage(n: number): void {
    this.page.set(n);
    writeQuery(this.router, this.route, { page: n > 1 ? n : null });
    this.loadRuns();
  }

  /** A new suite filter: page 1, both run reads, kept in the URL. */
  setSuite(v: string): void {
    this.suite.set(v);
    this.page.set(1);
    writeQuery(this.router, this.route, { suite: v || null, page: null });
    this.loadRuns();
    this.loadLatest();
  }

  /** One Refresh for every read on the page (suites, runs, eval cases). */
  loadAll(quiet = false): void {
    this.refreshError.set(null);
    this.loadSuites(quiet);
    this.loadRuns(quiet);
    this.loadLatest(quiet);
    this.loadEvals(quiet);
  }

  loadSuites(quiet = false): void {
    this.read(this.api.benchmarkSuites(), this.suites, 'The suites could not be read.', quiet);
  }

  loadRuns(quiet = false): void {
    this.read(
      this.api.benchmarkRuns({
        suite: this.suite() || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      }),
      this.runs,
      'The benchmark runs could not be read.',
      quiet,
      (d) => !(d as PagedData<unknown>).data?.length,
    );
  }

  loadLatest(quiet = false): void {
    this.read(
      this.api.benchmarkRuns({
        suite: this.suite() || null,
        status: 'Completed',
        currentPage: 1,
        itemCountPerPage: 1,
      }),
      this.latest,
      'The latest completed run could not be read.',
      quiet,
      (d) => !(d as PagedData<unknown>).data?.length,
    );
  }

  loadEvals(quiet = false): void {
    this.read(this.agents.evalCases(), this.evals, 'The eval cases could not be read.', quiet);
  }

  private read<T>(
    call: Observable<ResponseData<T>>,
    target: WritableSignal<PanelState<T>>,
    fallback: string,
    quiet: boolean,
    isEmpty?: (d: T) => boolean,
  ): void {
    if (!quiet || !target().data) target.set(LOADING);
    this.inFlight.update((n) => n + 1);
    call.subscribe({
      next: (r) => {
        this.inFlight.update((n) => n - 1);
        const s = envelopeState(r, fallback, isEmpty);
        if (quiet && s.status !== 'ready' && s.status !== 'empty' && target().data) {
          // A failed quiet refresh keeps the rows and says so.
          this.refreshError.set(s.message ?? fallback);
          return;
        }
        target.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        this.inFlight.update((n) => n - 1);
        if (quiet && target().data) {
          this.refreshError.set(failureState(e, fallback).message ?? fallback);
          return;
        }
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
    if (this.busy()) return;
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
        const id = Number(r.data);
        this.notice.set({
          tone: 'ok',
          text: `Benchmark run #${r.data} queued.`,
          ...(Number.isInteger(id) && id > 0 ? { runId: id } : {}),
        });
        this.page.set(1);
        writeQuery(this.router, this.route, { page: null });
        this.loadRuns(true);
        this.loadLatest(true);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.startError.set(writeFailure(e, 'The run was refused.').message);
      },
    });
  }
}
