import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTimelineComponent,
  num,
  spaced,
  verdictState,
  type RkFact,
  type RkKpi,
  type RkState,
  type RkTimelineItem,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiRefComponent } from '../../components/ri-kit/ri-ref.component';
import {
  CHANNEL_LABEL,
  SEALED_BADGE,
  channelRanks,
  noRelevantPrecedent,
  relatedItemRoute,
  relatedQueryProblems,
  visibleToViewer,
} from '../../model/ri-judgment';
import { INTEL } from '../../model/ri-links';
import { riState } from '../../model/ri-states';
import { RiJudgmentApiService } from '../../services/ri-judgment-api.service';
import {
  RELATED_SUBJECT_KINDS,
  type RelatedQuery,
  type RelatedSubjectKind,
  type RelatedWorkItem,
  type RelatedWorkResult,
} from '../../types/ri-judgment.types';

/** Two example questions for the idle state (they only fill the form). */
const EXAMPLES = [
  'Does compression predict EURUSD H1 entries?',
  'Has a momentum filter been tested on GBPUSD?',
];

/**
 * Related work (RI-8, FR-25): for a question in words, or a record (descriptor / question / finding), the engine ranks
 * earlier work in separate channels — identity, structured descriptor overlap, lexical, explicit links (and, for agents
 * only, a model channel) — and explains each result: what matches, what differs (unknowns stated), what can be reused
 * (the EXECUTED implementation, never the amended-away proposal), its plan and recorded figures, and its classification.
 * READ-ONLY: nothing is merged, linked, superseded or suppressed; a duplicate classification is advice. When no record
 * reaches a relevance floor the answer is "No relevant precedent" — its own state, never an empty list. `?q=` /
 * `?subjectKind=&subjectId=` deep-link. FR-26: a sealed result, and any key, hit, link or contradiction naming it, is
 * dropped for a viewer without intel.admin; every count here is of the rows that remain.
 */
@Component({
  selector: 'app-ri-related',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RkTimelineComponent,
    RiRefComponent,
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
      .query {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 10px;
        align-items: flex-end;
      }
      .query label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .query .grow {
        flex: 1 1 22rem;
        min-width: 0;
      }
      .query .narrow .input {
        width: 9ch;
      }
      .problem {
        margin: 6px 0 0;
        color: var(--rk-tone-warn);
        font-size: 12px;
      }
      .examples {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 8px;
      }
      .linkbtn {
        background: none;
        border: 0;
        padding: 0;
        color: var(--accent);
        font: inherit;
        cursor: pointer;
        text-decoration: underline;
        text-underline-offset: 2px;
      }
      .meta {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        align-items: center;
        margin: 0 0 8px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 3px;
      }
      .title {
        min-width: 200px;
        overflow-wrap: anywhere;
      }
      .nowrap,
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      tr.detail > td {
        background: var(--rk-surface-sunken);
        border-top: 0;
      }
      .cols {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
        gap: 8px 16px;
      }
      .cols h4 {
        margin: 0 0 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .cols ul {
        margin: 0;
        padding-left: 16px;
        font-size: 12.5px;
      }
      .line {
        margin: 6px 0 0;
        font-size: 12.5px;
      }
      .sub {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .na {
        color: var(--text-tertiary);
      }
      details.more {
        margin-top: 6px;
        font-size: 12.5px;
      }
      details.more > summary {
        cursor: pointer;
        color: var(--accent);
      }
      .hits {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .hits li {
        padding: 2px 0;
        font-size: 12px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · Related work"
      title="Related work"
      [kpis]="state().data ? kpis() : []"
      kpiLabel="This answer"
      [asOf]="state().data ? readAt() : undefined"
      [source]="state().data ? 'related, retrieval ' + state().data!.retrievalVersion : null"
      [rail]="!!state().data"
      railLabel="What the question asks"
      testId="ri-related-summary"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="run()" />
      </ng-container>
      <p rkLede class="lede">
        Has this — or something that bears on it — been tested before, and what can be reused from
        what actually ran? Read-only: nothing is merged or linked; a duplicate classification is
        advice.
      </p>

      <rk-section title="Ask" hint="A question in words, or a record by kind and id.">
        <form class="query" (submit)="$event.preventDefault(); submit()" aria-label="Related work">
          <label class="grow">
            Question ({{ q().trim().length }}/1000)
            <input
              class="input"
              type="search"
              name="q"
              maxlength="1000"
              [ngModel]="q()"
              (ngModelChange)="q.set($event); touched.set(true)"
              data-testid="ri-related-q"
            />
          </label>
          <label>
            or a record
            <select
              class="input"
              name="subjectKind"
              [ngModel]="subjectKind()"
              (ngModelChange)="subjectKind.set($event); touched.set(true)"
              data-testid="ri-related-kind"
            >
              <option value="">—</option>
              @for (k of subjectKinds; track k) {
                <option [value]="k">{{ kindWords(k) }}</option>
              }
            </select>
          </label>
          <label class="narrow">
            Record id
            <input
              class="input"
              type="number"
              min="1"
              step="1"
              name="subjectId"
              [ngModel]="subjectId()"
              (ngModelChange)="subjectId.set($event); touched.set(true)"
              data-testid="ri-related-id"
            />
          </label>
          <label class="narrow">
            Results
            <input
              class="input"
              type="number"
              min="1"
              max="50"
              step="1"
              name="take"
              [ngModel]="take()"
              (ngModelChange)="take.set($event); touched.set(true)"
              data-testid="ri-related-take"
            />
          </label>
          <button
            type="submit"
            class="btn btn-sm btn-primary"
            [disabled]="problems().length > 0 || state().status === 'loading'"
            data-testid="ri-related-submit"
          >
            Explain
          </button>
        </form>
        @if (touched()) {
          @for (p of problems(); track p) {
            <p class="problem" role="status">{{ p }}</p>
          }
        }
      </rk-section>

      @if (state().status === 'idle') {
        <rk-state
          status="empty"
          title="Ask a question in words, or pick a record"
          message="The engine ranks earlier work in five channels — identity, structured overlap, lexical, links and (for agents) a model — and explains what matches, differs and can be reused."
        />
        <div class="examples">
          @for (e of examples; track e) {
            <button type="button" class="btn btn-sm" (click)="useExample(e)">Try: {{ e }}</button>
          }
        </div>
      } @else if (state().status === 'loading') {
        <div data-testid="rs-panel-loading">
          <rk-skeleton shape="table" [count]="5" label="Ranking earlier work…" />
        </div>
      } @else {
        <rk-state
          [panel]="state()"
          [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
          (retry)="run()"
        />
      }

      @if (state().data; as r) {
        <div data-testid="ri-related-answer">
          <p class="meta" data-testid="ri-related-meta">
            <rk-chip
              kind="fact"
              key="retrieval"
              [label]="r.retrievalVersion"
              [mono]="true"
              size="sm"
            />
            <span
              >Retrieval <code>{{ r.retrievalVersion }}</code></span
            >
            <span aria-hidden="true">·</span>
            <span>embeddings {{ r.embeddingsUsed ? 'used' : 'not used (no provider)' }}</span>
            @if (r.modelUsed) {
              <span aria-hidden="true">·</span>
              <span
                >model {{ r.modelId ?? 'not named' }}
                @if (r.modelLlmInvocationId) {
                  (invocation #{{ r.modelLlmInvocationId }})
                }
              </span>
            } @else {
              <span aria-hidden="true">·</span><span>model channel not used</span>
            }
            @if (r.belowRelevanceFloor) {
              <span aria-hidden="true">·</span>
              <span>{{ r.belowRelevanceFloor }} below the relevance floor</span>
            }
          </p>

          @if (none()) {
            <p class="notice notice--warn" role="status" data-testid="ri-related-none">
              <span><strong>No relevant precedent.</strong> {{ r.note }}</span>
            </p>
          } @else {
            <rk-section
              title="Earlier work"
              [count]="items().length"
              countNoun="results"
              [hint]="r.note"
              [flush]="true"
            >
              <p class="sr-only" data-testid="ri-related-note">{{ r.note }}</p>
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Related work results table"
              >
                <table class="rk-table">
                  <caption class="sr-only">
                    Earlier work, ranked; each result with what matches, differs and can be reused
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" class="num">Rank</th>
                      <th scope="col">Classification</th>
                      <th scope="col">Record</th>
                      <th scope="col">Title</th>
                      <th scope="col">Channels (rank in each)</th>
                      <th scope="col" class="num">Score</th>
                      <th scope="col">Result</th>
                    </tr>
                  </thead>
                  @for (it of items(); track it.key) {
                    <tbody
                      [attr.id]="anchor(it.key)"
                      [attr.data-testid]="'ri-related-item-' + it.key"
                    >
                      <tr>
                        <th scope="row" class="num">#{{ it.rank }}</th>
                        <td>
                          <span data-testid="ri-related-class"
                            ><rk-chip [state]="classState(it.classification)" size="sm"
                          /></span>
                        </td>
                        <td class="nowrap">
                          @if (itemRoute(it); as link) {
                            <a [routerLink]="link.route" [queryParams]="link.query"
                              >{{ it.kind }} #{{ it.id }}</a
                            >
                          } @else {
                            <span>{{ it.kind }} #{{ it.id }}</span>
                          }
                          <code class="sub">{{ it.key }}</code>
                        </td>
                        <td class="title">
                          {{ it.title }}
                          <span class="chips">
                            @if (it.sealed) {
                              <span data-testid="ri-sealed-badge"
                                ><rk-chip
                                  tone="hidden"
                                  label="Sealed"
                                  size="sm"
                                  [hint]="sealedBadge"
                              /></span>
                            }
                            @if (it.descriptorStatus === 'Ambiguous') {
                              <rk-chip tone="bad" label="Ambiguous descriptor" size="sm" />
                            }
                          </span>
                        </td>
                        <td>
                          <span class="chips">
                            @for (c of ranks(it); track c.channel) {
                              <rk-chip
                                kind="count"
                                [label]="c.channel + ' #' + c.rank"
                                size="sm"
                                [hint]="channelLabel[c.channel] ?? c.channel"
                              />
                            }
                          </span>
                          @if (it.relevantBy?.length) {
                            <span class="sub">relevant by {{ it.relevantBy!.join(', ') }}</span>
                          }
                        </td>
                        <td class="num">{{ n(it.score, 4) }}</td>
                        <td>
                          @if (it.resultKind) {
                            <rk-chip [state]="resultState(it.resultKind)" size="sm" />
                          } @else {
                            <span class="na">not recorded</span>
                          }
                        </td>
                      </tr>
                      <tr class="detail">
                        <td colspan="7">
                          <p class="sub">{{ it.classificationReason }}</p>
                          <div class="cols">
                            <div>
                              <h4>Matches</h4>
                              <ul data-testid="ri-related-matches">
                                @for (m of it.matches; track m) {
                                  <li>{{ m }}</li>
                                } @empty {
                                  <li class="na">nothing stated</li>
                                }
                              </ul>
                            </div>
                            <div>
                              <h4>Differs</h4>
                              <ul data-testid="ri-related-differs">
                                @for (m of it.differs; track m) {
                                  <li>{{ m }}</li>
                                } @empty {
                                  <li class="na">nothing stated</li>
                                }
                              </ul>
                            </div>
                            <div>
                              <h4>Reusable</h4>
                              <ul data-testid="ri-related-reusable">
                                @for (m of it.reusable; track m) {
                                  <li>{{ m }}</li>
                                } @empty {
                                  <li class="na">nothing</li>
                                }
                              </ul>
                            </div>
                          </div>
                          <p class="line" data-testid="ri-related-impl">
                            Executed: <strong>{{ it.executedImplementation ?? 'unknown' }}</strong>
                            @if (
                              it.proposedImplementation &&
                              it.proposedImplementation !== it.executedImplementation
                            ) {
                              · proposed {{ it.proposedImplementation }} (not what ran — not reused)
                            }
                            · result {{ it.resultKind || 'not recorded' }}
                          </p>
                          @if (it.unknowns.length) {
                            <p class="line">
                              Unknown:
                              @for (u of it.unknowns; track u) {
                                <rk-chip kind="fact" [label]="u" [mono]="true" size="sm" />
                              }
                            </p>
                          }
                          @if (it.plan.length || it.results.length) {
                            <details class="more">
                              <summary>
                                Plan ({{ it.plan.length }} stages) and recorded figures ({{
                                  it.results.length
                                }})
                              </summary>
                              <div class="cols">
                                <div>
                                  <h4>Plan</h4>
                                  <rk-timeline
                                    [items]="planItems(it)"
                                    emptyText="No plan stages recorded."
                                  />
                                </div>
                                <div>
                                  <h4>Recorded figures</h4>
                                  @if (it.results.length) {
                                    <div
                                      class="rk-table-wrap"
                                      tabindex="0"
                                      role="region"
                                      [attr.aria-label]="'Recorded figures of ' + it.key"
                                    >
                                      <table class="rk-table rk-table--compact">
                                        <caption class="sr-only"
                                          >Recorded figures of {{ it.key }}</caption
                                        >
                                        <thead>
                                          <tr>
                                            <th scope="col">Population</th>
                                            <th scope="col">Metric</th>
                                            <th scope="col" class="num">Value</th>
                                            <th scope="col" class="num">n</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          @for (f of it.results; track $index) {
                                            <tr>
                                              <th scope="row"
                                                >{{ f.population
                                                }}{{ f.variant ? ' · ' + f.variant : '' }}</th
                                              >
                                              <td>{{ label(f.metric) }}</td>
                                              <td class="num">{{ n(f.value, 4) }}</td>
                                              <td class="num">{{
                                                f.count === null ? '—' : n(f.count)
                                              }}</td>
                                            </tr>
                                          }
                                        </tbody>
                                      </table>
                                    </div>
                                  } @else {
                                    <p class="na">No figures recorded.</p>
                                  }
                                </div>
                              </div>
                            </details>
                          }
                        </td>
                      </tr>
                    </tbody>
                  }
                </table>
              </div>
            </rk-section>
          }

          @if (contradictions().length) {
            <rk-section
              title="Contradictions (both kept)"
              [count]="contradictions().length"
              countNoun="contradictions"
              tone="bad"
              hint="Two records disagree on the same decision; neither is suppressed."
              testId="ri-related-contradictions"
              [flush]="true"
            >
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Contradictions table"
              >
                <table class="rk-table">
                  <caption class="sr-only">Contradictions between results</caption>
                  <thead>
                    <tr>
                      <th scope="col">Record A</th>
                      <th scope="col">Record B</th>
                      <th scope="col">Why</th>
                      <th scope="col">Scope overlap</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of contradictions(); track c.keyA + c.keyB) {
                      <tr>
                        <th scope="row">
                          <ng-container
                            *ngTemplateOutlet="keyCell; context: { $implicit: c.keyA }"
                          />
                        </th>
                        <td
                          ><ng-container
                            *ngTemplateOutlet="keyCell; context: { $implicit: c.keyB }"
                        /></td>
                        <td>{{ c.why }}</td>
                        <td>{{ c.scopeOverlap }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </rk-section>
          }

          <rk-section
            title="Channels"
            [count]="channels().length"
            countNoun="channels"
            hint="Each channel ranks separately; a hit links to its result above."
            [flush]="true"
          >
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Channels table">
              <table class="rk-table" data-testid="ri-related-channels">
                <caption class="sr-only">Channel hits</caption>
                <thead>
                  <tr>
                    <th scope="col">Channel</th>
                    <th scope="col" class="num">Candidates</th>
                    <th scope="col">Hits (rank · record · score · coverage · evidence)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (ch of channels(); track ch.channel) {
                    <tr>
                      <th scope="row">{{ channelLabel[ch.channel] ?? ch.channel }}</th>
                      <td class="num">{{ n(ch.candidates) }}</td>
                      <td>
                        <ul class="hits">
                          @for (h of ch.hits; track h.key) {
                            <li>
                              #{{ h.rank }}
                              @if (isResult(h.key)) {
                                <button
                                  type="button"
                                  class="linkbtn"
                                  [attr.aria-label]="'Go to result ' + h.key"
                                  (click)="scrollTo(h.key)"
                                >
                                  <code>{{ h.key }}</code>
                                </button>
                              } @else {
                                <code>{{ h.key }}</code>
                              }
                              · score {{ n(h.score, 3) }}
                              @if (h.coverage !== null && h.coverage !== undefined) {
                                · coverage {{ n(h.coverage * 100, 0) }} %
                              }
                              <span class="sub">{{ h.evidence.join('; ') }}</span>
                            </li>
                          } @empty {
                            <li class="na">no hit</li>
                          }
                        </ul>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </rk-section>
        </div>
      }

      <ng-container rkRail>
        @if (state().data; as r) {
          <rk-section title="The probe" hint="What the engine read the question as.">
            <div data-testid="ri-related-probe">
              <rk-fact-grid [facts]="probeFacts(r)" [columns]="1" />
              @if (r.probe.subjectKey) {
                <p class="line"> Subject <app-ri-ref [ref]="r.probe.subjectKey" /> </p>
              }
            </div>
          </rk-section>
        }
      </ng-container>
    </rk-page-shell>

    <ng-template #keyCell let-key>
      @if (itemByKey(key); as it) {
        @if (itemRoute(it); as link) {
          <a [routerLink]="link.route" [queryParams]="link.query">{{ it.title }}</a>
        } @else {
          {{ it.title }}
        }
        <code class="sub">{{ key }}</code>
      } @else {
        <code>{{ key }}</code>
      }
    </ng-template>
  `,
})
export class RiRelatedPageComponent implements OnInit {
  private readonly api = inject(RiJudgmentApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly subjectKinds = RELATED_SUBJECT_KINDS;
  readonly channelLabel = CHANNEL_LABEL;
  readonly sealedBadge = SEALED_BADGE;
  readonly ranks = channelRanks;
  readonly examples = EXAMPLES;

  readonly q = signal('');
  readonly subjectKind = signal<RelatedSubjectKind | ''>('');
  readonly subjectId = signal<number | null>(null);
  readonly take = signal(10);
  readonly touched = signal(false);
  readonly state = signal<PanelState<RelatedWorkResult>>(IDLE);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly isAdmin = computed(() => this.auth.hasPermission(Permission.IntelAdmin));

  readonly request = computed<RelatedQuery>(() => {
    const text = this.q().trim();
    const kind = this.subjectKind() || null;
    const id = Number(this.subjectId());
    return {
      q: text || null,
      subjectKind: kind,
      subjectId: kind && Number.isInteger(id) && id > 0 ? id : null,
      take: Number(this.take()),
    };
  });
  readonly problems = computed(() => relatedQueryProblems(this.request()));
  readonly items = computed(() =>
    visibleToViewer(this.state().data?.results ?? [], this.isAdmin(), (i) => i.sealed),
  );
  /** Keys of sealed results: for a viewer without intel.admin no channel hit or contradiction may name them either. */
  private readonly hiddenKeys = computed(() =>
    this.isAdmin()
      ? new Set<string>()
      : new Set((this.state().data?.results ?? []).filter((i) => i.sealed).map((i) => i.key)),
  );
  private readonly visibleByKey = computed(
    () => new Map(this.items().map((i) => [i.key, i] as const)),
  );
  readonly channels = computed(() =>
    (this.state().data?.channels ?? []).map((c) => ({
      ...c,
      hits: c.hits.filter((h) => !this.hiddenKeys().has(h.key)),
    })),
  );
  readonly contradictions = computed(() =>
    (this.state().data?.contradictions ?? []).filter(
      (c) => !this.hiddenKeys().has(c.keyA) && !this.hiddenKeys().has(c.keyB),
    ),
  );
  readonly none = computed(() => {
    const r = this.state().data;
    return noRelevantPrecedent(r) || (!!r && this.items().length === 0);
  });

  /** Counts of what this viewer was shown (never of what was held back). */
  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const items = this.items();
    return [
      { label: 'Results', value: items.length, caption: `of ${this.request().take} asked for` },
      {
        label: 'Likely duplicates',
        value: items.filter((i) => i.classification === 'likely-duplicate').length,
        caption: 'advice only — nothing is merged',
      },
      {
        label: 'Contradictions',
        value: this.contradictions().length,
        caption: 'both records kept',
        tone: this.contradictions().length ? 'bad' : undefined,
      },
      {
        label: 'Below the relevance floor',
        value: r.belowRelevanceFloor ?? null,
        caption: 'candidates not offered',
      },
      {
        label: 'Channels with a hit',
        value: `${this.channels().filter((c) => c.hits.length).length} of ${this.channels().length}`,
      },
    ];
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    const q = qp.get('q');
    const kind = qp.get('subjectKind');
    const id = Number(qp.get('subjectId'));
    if (q) this.q.set(q.slice(0, 1000));
    if (kind && (RELATED_SUBJECT_KINDS as readonly string[]).includes(kind)) {
      this.subjectKind.set(kind as RelatedSubjectKind);
      if (Number.isInteger(id) && id > 0) this.subjectId.set(id);
    }
    const take = Number(qp.get('take'));
    if (Number.isInteger(take) && take >= 1 && take <= 50) this.take.set(take);
    if (!this.problems().length) this.run();
  }

  kindWords(k: string): string {
    return spaced(k);
  }
  label(name: string): string {
    return spaced(name);
  }
  n(v: number | null | undefined, digits?: number): string {
    return num(v, digits);
  }
  classState(c: string): RkState {
    return riState('classification', c);
  }
  resultState(r: string): RkState {
    return verdictState(r);
  }
  anchor(key: string): string {
    return `ri-rel-${key.replace(/[^A-Za-z0-9_-]/g, '-')}`;
  }
  scrollTo(key: string): void {
    const el = document.getElementById(this.anchor(key));
    el?.scrollIntoView({ block: 'center' });
    (el?.querySelector('a, th') as HTMLElement | null)?.focus?.();
  }
  isResult(key: string): boolean {
    return this.visibleByKey().has(key);
  }
  itemByKey(key: string): RelatedWorkItem | null {
    return this.visibleByKey().get(key) ?? null;
  }

  /** Descriptor → its detail, question → question detail, finding → finding detail, an import → Imports. */
  itemRoute(
    it: RelatedWorkItem,
  ): { route: string | (string | number)[]; query: Record<string, number> | null } | null {
    const r = relatedItemRoute(it);
    if (r) return { route: r, query: null };
    if (it.kind === 'finding') return { route: [INTEL, 'findings', it.id], query: null };
    if (it.kind === 'import') return { route: [INTEL, 'imports'], query: { candidate: it.id } };
    return null;
  }

  planItems(it: RelatedWorkItem): RkTimelineItem[] {
    return it.plan.map((st, i) => ({
      id: i,
      at: null,
      kind: st.stage,
      title: st.subject,
      tone: st.stage === 'Executed' ? 'ok' : st.stage === 'Amended' ? 'warn' : 'info',
      detail: `source: ${st.source}`,
    }));
  }

  probeFacts(r: RelatedWorkResult): RkFact[] {
    const concepts = Object.entries(r.probe?.concepts ?? {}).filter(([, v]) => v?.length);
    return [
      { label: 'Decision', value: r.probe.decisionKind, empty: 'not stated' },
      {
        label: 'Identity keys',
        value: r.probe.identityKeys.length ? r.probe.identityKeys.join(', ') : null,
        mono: true,
        empty: 'none',
      },
      ...concepts.map(([dimension, values]) => ({
        label: spaced(dimension),
        value: values.join(', '),
      })),
      ...(r.query ? [{ label: 'Question as asked', value: r.query, wide: true } as RkFact] : []),
    ];
  }

  useExample(text: string): void {
    this.q.set(text);
    this.subjectKind.set('');
    this.subjectId.set(null);
    this.submit();
  }

  submit(): void {
    this.touched.set(true);
    if (this.problems().length) return;
    const r = this.request();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: r.q,
        subjectKind: r.subjectKind,
        subjectId: r.subjectId,
        take: r.take === 10 ? null : r.take,
      },
      replaceUrl: true,
    });
    this.run();
  }

  run(): void {
    if (this.problems().length) return;
    this.state.set(LOADING);
    this.api.related(this.request()).subscribe({
      next: (r) => {
        this.state.set(envelopeState(r, 'Related work was refused.', () => false));
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => this.state.set(failureState(e, 'Related work failed.')),
    });
  }
}
