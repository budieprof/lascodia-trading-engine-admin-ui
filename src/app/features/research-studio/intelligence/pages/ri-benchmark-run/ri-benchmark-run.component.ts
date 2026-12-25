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
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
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
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiDocFactsComponent, RiRailComponent, RiStaleComponent } from '../../components/ri-kit';
import type { RiHint, RiProvenance } from '../../components/ri-kit';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import {
  failureLines,
  metricRows,
  rateText,
  ratioText,
  resultForViewer,
} from '../../model/ri-judgment';
import { INTEL, related, relatedRows, riTrail, type RiRelated } from '../../model/ri-links';
import { rkToneOf } from '../../model/ri-states';
import { readInt, readStr, showingText, writeQuery } from '../../model/ri-url';
import {
  TOP_FIVE_BAR_PCT,
  exitState,
  modeWords,
  retrievalWords,
  runDuration,
  runState,
  variantWords,
} from '../../model/ri-view-benchmark';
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
 * material — only a person holding intel.admin sees them ("sealed — intel.admin only" otherwise, never a blank that looks
 * like "nothing"). Read only.
 */
@Component({
  selector: 'app-ri-benchmark-run',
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
    RiDocFactsComponent,
    RiRailComponent,
    RiStaleComponent,
    RiTranscriptComponent,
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
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .bars {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .bars li {
        display: grid;
        grid-template-columns: minmax(0, 11rem) minmax(0, 1fr) auto;
        gap: 8px;
        align-items: center;
        font-size: 12.5px;
      }
      .bars .track {
        position: relative;
        height: 10px;
        border-radius: 3px;
        background: var(--rk-surface-sunken);
        overflow: hidden;
      }
      .bars .fill {
        position: absolute;
        inset: 0 auto 0 0;
        border-radius: 0 3px 3px 0;
        background: var(--rk-tone-info);
      }
      .bars .val {
        font-variant-numeric: tabular-nums;
        color: var(--text-secondary);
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
      .progress {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 0 0 8px;
        font-size: 12.5px;
      }
      .progress progress {
        flex: 1 1 200px;
        max-width: 360px;
      }
      details.sealed > summary {
        cursor: pointer;
        color: var(--accent);
      }
      details.sealed {
        min-width: 260px;
      }
      .fails {
        margin: 6px 0;
        padding-left: 16px;
        color: var(--rk-tone-bad);
      }
      .k {
        margin: 6px 0 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="6" label="Loading the benchmark run…" />
        <rk-skeleton shape="facts" [count]="8" />
      </div>
    } @else if (!run()) {
      <rk-state
        [panel]="state()"
        [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
        emptyText="The engine returned nothing for this run."
        (retry)="load()"
      />
      <p class="small">
        <a [routerLink]="[intel, 'benchmark']">← Decision benchmark</a>
      </p>
    }

    @if (run(); as r) {
      <rk-page-shell
        [eyebrow]="
          'Benchmark run #' + r.id + ' · ' + modeWords(r.mode) + ' · ' + retrievalWords(r.retrieval)
        "
        [title]="r.label || 'Run #' + r.id"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Run at a glance"
        [asOf]="readAt()"
        [source]="
          r.completedAtUtc
            ? 'completed ' + stamp(r.completedAtUtc)
            : 'still running — figures so far'
        "
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-brun-main"
      >
        <ng-container rkStatus>
          <span data-testid="ri-brun-status"
            ><rk-chip [state]="runState(r.status)" [hint]="r.statusReason ?? r.status" />
            @if (r.statusReason) {
              <span class="sub"> — {{ r.statusReason }}</span>
            }
          </span>
          <span data-testid="ri-brun-exit"><rk-chip [state]="exitState(r)" /></span>
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true); loadResults(true)" />
        </ng-container>
        <p rkLede class="lede">
          Did this run pass, where did it fail and what did it cost? Read only. Exit criteria: all
          required precedents in the top five for at least {{ bar }} % of cases (a plan default), no
          automatic merge, no restricted disclosure and f01. Case material is sealed — shown only to
          intel.admin.
        </p>

        <ng-container rkNotice>
          <app-ri-stale
            [message]="refreshError()"
            [readAt]="readAt()"
            (retry)="load(true); loadResults(true)"
          />
          @if (r.status === 'Running') {
            <p class="progress" role="status" data-testid="ri-brun-progress">
              <span>Scoring {{ ofTotal(r.casesScored, r.caseCount) }} cases</span>
              <progress [value]="r.casesScored" [max]="r.caseCount || 1"></progress>
            </p>
          }
        </ng-container>

        <div class="sections">
          <div class="pair">
            <rk-section
              title="Metrics"
              hint="Every figure with its denominator; a rate over nothing reads “no cases”, never 0 %."
              [flush]="!!metrics()"
            >
              @if (metrics(); as rows) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Run metrics table"
                >
                  <table class="rk-table" data-testid="ri-brun-metrics">
                    <caption class="sr-only"> Run metrics </caption>
                    <thead>
                      <tr>
                        <th scope="col">Measure</th>
                        <th scope="col" class="num">Count of denominator</th>
                        <th scope="col">Reading</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (m of rows; track m.label) {
                        <tr>
                          <th scope="row">{{ m.label }}</th>
                          <td class="num">{{ m.value }}</td>
                          <td><rk-chip [state]="metricState(m.tone)" size="sm" /></td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <rk-state
                  status="empty"
                  [compact]="true"
                  title="No metrics yet"
                  message="No metrics yet — the run is queued or running. The worker writes them when it finishes."
                />
              }
            </rk-section>
            <rk-section
              title="Top five by variant"
              hint="All required precedents in the top five, per case variant (bar = rate; 0/0 = no cases)."
            >
              @if (byVariant().length) {
                <ul class="bars" data-testid="ri-brun-variants">
                  @for (v of byVariant(); track v.variant) {
                    <li>
                      <span>{{ variantWords(v.variant) }}:</span>
                      <span class="track" aria-hidden="true">
                        @if (v.pct !== null) {
                          <span class="fill" [style.width.%]="v.pct"></span>
                        }
                      </span>
                      <span class="val">{{ v.text }}</span>
                    </li>
                  }
                </ul>
              } @else {
                <p class="muted small">No per-variant figures yet.</p>
              }
            </rk-section>
          </div>

          <rk-section
            title="Scored cases"
            [count]="results().data?.pager?.totalItemCount ?? null"
            countNoun="cases"
            hint="Engine order. Filter to the failed cases to see where it failed."
            [flush]="!!rows().length"
          >
            <div rkToolbar class="filters">
              <label>
                Outcome
                <select
                  class="input"
                  [ngModel]="passed()"
                  (ngModelChange)="setFilter('passed', $event)"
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
                  class="input"
                  [ngModel]="variant()"
                  (ngModelChange)="setFilter('variant', $event)"
                  data-testid="ri-brun-variant"
                >
                  <option value="">Any</option>
                  @for (v of variants; track v) {
                    <option [value]="v">{{ variantWords(v) }}</option>
                  }
                </select>
              </label>
            </div>
            @if (!isAdmin()) {
              <p class="muted small" data-testid="ri-brun-sealed-note" style="margin: 8px 14px">
                Case questions, expectations and retrieval details are sealed: only
                <code>intel.admin</code> sees them.
              </p>
            }
            @if (results().status === 'loading') {
              <rk-skeleton shape="table" [count]="5" label="Loading the scored cases…" />
            } @else {
              <rk-state
                [panel]="results()"
                [compact]="true"
                [title]="
                  results().status === 'notFound' ? 'Hidden from you or does not exist' : null
                "
                emptyText="No scored case matches."
                (retry)="loadResults()"
              />
            }
            @if (results().data; as p) {
              @if (rows().length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Scored cases table"
                >
                  <table class="rk-table" data-testid="ri-brun-results">
                    <caption class="sr-only"> Scored cases </caption>
                    <thead>
                      <tr>
                        <th scope="col">Case</th>
                        <th scope="col">Family</th>
                        <th scope="col">Variant</th>
                        <th scope="col">Outcome</th>
                        <th scope="col" class="num">Required in top five</th>
                        <th scope="col" class="num">Wrong duplicates</th>
                        <th scope="col" class="num">Contradictions covered</th>
                        <th scope="col" class="num">Disclosures</th>
                        <th scope="col" class="num">Merges</th>
                        <th scope="col">Executed revision</th>
                        <th scope="col">Designer action</th>
                        <th scope="col" class="num">Tokens</th>
                        <th scope="col">Sealed details</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (x of rows(); track x.id) {
                        <tr [attr.data-testid]="'ri-brun-case-' + x.id">
                          <th scope="row"
                            ><code>{{ x.caseKey }}</code></th
                          >
                          <td
                            ><code>{{ x.familyKey }}</code></td
                          >
                          <td>
                            {{ variantWords(x.variant) }}
                            @if (x.heldOut) {
                              <div><rk-chip tone="info" size="sm" label="held out" /></div>
                            }
                          </td>
                          <td>
                            <rk-chip
                              [tone]="x.passed ? 'ok' : 'bad'"
                              [label]="x.passed ? 'passed' : 'failed'"
                              size="sm"
                            />
                          </td>
                          <td class="num">
                            {{ x.requiredInTopFive }}/{{ x.requiredTotal }}
                            @if (x.requiredTotal && !x.allRequiredInTopFive) {
                              <div class="sub">not all</div>
                            }
                          </td>
                          <td class="num" [class.tone-bad]="x.incorrectDuplicates > 0">
                            {{ x.incorrectDuplicates }}
                          </td>
                          <td class="num">
                            {{ x.contradictionsCovered }}/{{ x.contradictionsExpected }}
                          </td>
                          <td class="num" [class.tone-bad]="x.restrictedDisclosures > 0">
                            {{ x.restrictedDisclosures }}
                          </td>
                          <td class="num" [class.tone-bad]="x.automaticMerges > 0">
                            {{ x.automaticMerges }}
                          </td>
                          <td
                            ><rk-chip [state]="correct(x.executedRevisionCorrect)" size="sm"
                          /></td>
                          <td>
                            {{ x.action ?? '—' }}
                            <div><rk-chip [state]="correct(x.actionCorrect)" size="sm" /></div>
                          </td>
                          <td class="num">{{ num(x.tokensUsed) }}</td>
                          <td>
                            @if (
                              isAdmin() && (x.question || x.detail || x.failures || x.expectation)
                            ) {
                              <details class="sealed" [attr.data-testid]="'ri-brun-detail-' + x.id">
                                <summary>Sealed details</summary>
                                @if (x.question) {
                                  <app-ri-transcript
                                    [text]="x.question"
                                    [allUntrusted]="true"
                                    untrustedLabel="Case question — sealed, untrusted"
                                  />
                                }
                                @if (failures(x).length) {
                                  <ul class="fails">
                                    @for (f of failures(x); track $index) {
                                      <li>{{ f }}</li>
                                    }
                                  </ul>
                                }
                                @if (x.expectation) {
                                  <p class="k">Expectation</p>
                                  <app-ri-doc-facts
                                    [doc]="x.expectation"
                                    [columns]="2"
                                    rawLabel="Expectation as recorded"
                                  />
                                }
                                @if (x.detail) {
                                  <p class="k">Retrieval detail</p>
                                  <app-ri-doc-facts
                                    [doc]="x.detail"
                                    [columns]="2"
                                    rawLabel="Detail as recorded"
                                  />
                                }
                              </details>
                            } @else if (!isAdmin()) {
                              <rk-chip
                                tone="hidden"
                                size="sm"
                                label="sealed — intel.admin only"
                                data-testid="ri-brun-admin-only"
                              />
                            } @else {
                              <span class="muted">none recorded</span>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
                <nav class="pager" aria-label="Scored case pages">
                  <span class="count" aria-live="polite">{{
                    showing(rows().length, p.pager.totalItemCount)
                  }}</span>
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="page() <= 1"
                    (click)="goPage(page() - 1)"
                  >
                    Previous
                  </button>
                  <span
                    >Page {{ page() }} of {{ pages(p) }} · {{ p.pager.totalItemCount }} cases</span
                  >
                  <button
                    type="button"
                    class="btn btn-sm"
                    [disabled]="page() >= pages(p)"
                    data-testid="ri-brun-next"
                    (click)="goPage(page() + 1)"
                  >
                    Next
                  </button>
                </nav>
              }
            }
          </rk-section>
        </div>

        <ng-container rkRail>
          <app-ri-rail
            [related]="links()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-brun"
          />
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class RiBenchmarkRunPageComponent implements OnInit {
  private readonly api = inject(RiJudgmentApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly bar = TOP_FIVE_BAR_PCT;
  readonly variants = BENCHMARK_VARIANTS;
  readonly runState = runState;
  readonly exitState = exitState;
  readonly modeWords = modeWords;
  readonly retrievalWords = retrievalWords;
  readonly variantWords = variantWords;
  readonly num = num;
  readonly ofTotal = ofTotal;
  readonly failures = (x: ResearchBenchmarkResult) => failureLines(x.failures);

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchBenchmarkRun>>(IDLE);
  readonly run = computed(() => this.state().data);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));
  readonly metrics = computed(() => metricRows(this.run()?.metrics));
  readonly byVariant = computed(() =>
    Object.entries(this.run()?.metrics?.topFiveByVariant ?? {}).map(([variant, r]) => ({
      variant,
      text: ratioText(r),
      pct:
        r && r.denominator
          ? Math.min(100, ((r.rate ?? r.numerator / r.denominator) || 0) * 100)
          : null,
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

  readonly trail = computed<RkCrumb[]>(() => {
    const r = this.run();
    if (!r) return [];
    return riTrail(
      [
        { kind: 'Benchmark', label: 'Decision benchmark', route: [INTEL, 'benchmark'] },
        { kind: 'Suite', label: `${r.suiteKey} v${r.suiteVersion}`, route: [INTEL, 'benchmark'] },
      ],
      { kind: 'Benchmark run', label: `#${r.id}` },
    );
  });

  readonly facts = computed<RkFact[]>(() => {
    const r = this.run();
    if (!r) return [];
    return [
      {
        label: 'Suite',
        value: `${r.suiteKey} v${r.suiteVersion}`,
        route: [INTEL, 'benchmark'],
      },
      { label: 'Suite digest', value: shortSha(r.suiteDigest), mono: true, hint: r.suiteDigest },
      { label: 'Retrieval version', value: r.retrievalVersion, mono: true },
      { label: 'Designer prompt', value: r.promptVersion, mono: true },
      {
        label: 'Model',
        value: r.provider || r.modelId ? `${r.provider ?? ''} ${r.modelId ?? ''}`.trim() : null,
        empty: r.mode === 'RealModel' ? 'not sent' : 'none — offline replay',
      },
      {
        label: 'Mandate charged',
        value: r.mandateId ? `#${r.mandateId}` : null,
        route: r.mandateId ? [INTEL, 'mandates', r.mandateId] : undefined,
        empty: 'none',
      },
      { label: 'Started', value: utcStamp(r.startedAtUtc), aside: `by ${r.startedBy}` },
      {
        label: 'Completed',
        value: r.completedAtUtc ? utcStamp(r.completedAtUtc) : null,
        empty: 'still running',
      },
      { label: 'Duration', value: runDuration(r), empty: 'still running' },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.run();
    if (!r) return [];
    const m = r.metrics;
    const has = !!m && m.cases != null;
    return [
      {
        label: 'Scored',
        value: ofTotal(r.casesScored, r.caseCount),
        caption: r.status === 'Running' ? 'cases so far' : 'cases',
      },
      {
        label: 'Passed',
        value: has ? ofTotal(m!.passed ?? 0, m!.cases ?? 0) : null,
        caption: 'cases',
      },
      {
        label: 'Top five',
        value:
          has && m!.casesWithRequired != null
            ? `${m!.allRequiredTopFive ?? 0}/${m!.casesWithRequired}`
            : null,
        caption: has
          ? `${rateText(m!.topFiveRate)} · bar ${this.bar} % (plan default)`
          : 'no metrics yet',
        tone: has && m!.topFiveRate != null && m!.topFiveRate * 100 < this.bar ? 'warn' : undefined,
      },
      {
        label: 'Held-out top five',
        value: m?.heldOutTopFive ? ratioText(m.heldOutTopFive) : null,
        caption: 'held-out families',
      },
      {
        label: 'Restricted disclosures',
        value: has ? (m!.restrictedDisclosures ?? null) : null,
        unit: 'cases',
        caption: 'must be 0',
        tone: m?.restrictedDisclosures ? 'bad' : undefined,
      },
      {
        label: 'Automatic merges',
        value: has ? (m!.automaticMerges ?? null) : null,
        unit: 'cases',
        caption: 'must be 0',
        tone: m?.automaticMerges ? 'bad' : undefined,
      },
      {
        label: 'Tokens',
        value: num(r.tokensUsed),
        unit: 'tokens',
        caption: r.mode === 'RealModel' ? 'spent on the model' : 'offline replay spends none',
      },
    ];
  });

  readonly links = computed<RiRelated[]>(() => {
    const r = this.run();
    if (!r) return [];
    return relatedRows([
      { kind: 'Benchmark', label: 'Decision benchmark', route: [INTEL, 'benchmark'] },
      related('mandate', r.mandateId, 'charged'),
      r.performanceRecordId
        ? {
            kind: 'Performance record',
            label: `#${r.performanceRecordId}`,
            route: [INTEL, 'performance'],
            aside: 'on Research performance',
          }
        : null,
    ]);
  });

  readonly hints = computed<RiHint[]>(() => {
    const r = this.run();
    if (!r) return [];
    const m = r.metrics;
    const out: RiHint[] = [];
    if (r.status === 'Running')
      out.push({
        tone: 'info',
        text: `Still scoring: ${ofTotal(r.casesScored, r.caseCount)} cases so far.`,
      });
    else if (r.exitCriteriaMet) out.push({ tone: 'ok', text: 'This run met the exit criteria.' });
    else
      out.push({
        tone: 'warn',
        text: `This run did not meet the exit criteria${r.statusReason ? ` — ${r.statusReason}` : ''}.`,
      });
    if (m?.restrictedDisclosures || m?.automaticMerges)
      out.push({
        tone: 'bad',
        text: `${m.restrictedDisclosures ?? 0} restricted disclosure(s) and ${m.automaticMerges ?? 0} automatic merge(s) — each fails the run on its own.`,
      });
    if (m?.topFiveRate != null && m.topFiveRate * 100 < this.bar)
      out.push({
        tone: 'warn',
        text: `Top five ${rateText(m.topFiveRate)} is under the ${this.bar} % plan default.`,
      });
    return out.slice(0, 3);
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const r = this.run();
    if (!r) return [];
    return [
      { key: 'run', label: `#${r.id}`, mono: true },
      { key: 'suite', label: shortSha(r.suiteDigest), mono: true },
      { key: 'started', label: utcStamp(r.startedAtUtc) },
      { key: 'by', label: r.startedBy },
    ];
  });

  ngOnInit(): void {
    const q = this.route.snapshot.queryParams;
    this.passed.set(['true', 'false'].includes(readStr(q, 'passed')) ? readStr(q, 'passed') : '');
    this.variant.set(readStr(q, 'variant'));
    this.page.set(readInt(q, 'page', 1) ?? 1);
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

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  correct(v: boolean | null): RkState {
    return v == null
      ? { tone: 'neutral', label: 'n/a' }
      : v
        ? { tone: 'ok', label: 'correct' }
        : { tone: 'bad', label: 'wrong' };
  }

  metricState(tone: string): RkState {
    const t = rkToneOf(tone);
    return {
      tone: t,
      label:
        t === 'ok' ? 'clear' : t === 'bad' ? 'fails' : t === 'warn' ? 'below the bar' : 'recorded',
    };
  }

  showing(shown: number, total: number): string {
    return showingText(this.page(), PAGE, shown, total);
  }

  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }

  setFilter(key: 'passed' | 'variant', value: string): void {
    (key === 'passed' ? this.passed : this.variant).set(value ?? '');
    this.page.set(1);
    this.syncUrl();
    this.loadResults();
  }

  goPage(n: number): void {
    this.page.set(n);
    this.syncUrl();
    this.loadResults();
  }

  private syncUrl(): void {
    writeQuery(this.router, this.route, {
      passed: this.passed() || null,
      variant: this.variant() || null,
      page: this.page() > 1 ? this.page() : null,
    });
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
    if (quiet) this.refreshError.set(null);
    this.api.benchmarkRun(this.id()).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The run could not be read.');
        if (quiet && s.status !== 'ready' && this.run()) {
          this.refreshError.set(s.message ?? 'The run could not be read.');
          return;
        }
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (quiet && this.run()) {
          this.refreshError.set(failureState(e, 'The run could not be read.').message);
          return;
        }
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
          if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.results().data) {
            this.refreshError.set(s.message ?? 'The scored cases could not be read.');
            return;
          }
          this.results.set(s);
        },
        error: (e: unknown) => {
          if (quiet && this.results().data) {
            this.refreshError.set(failureState(e, 'The scored cases could not be read.').message);
            return;
          }
          this.results.set(failureState(e, 'The scored cases could not be read.'));
        },
      });
  }
}
