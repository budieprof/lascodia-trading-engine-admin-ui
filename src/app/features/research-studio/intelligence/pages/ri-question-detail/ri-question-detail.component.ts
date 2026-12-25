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
import { ActivatedRoute, RouterLink } from '@angular/router';
import { merge, type Observable } from 'rxjs';

import type { PagedData, ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTimelineComponent,
  count,
  num,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkTimelineItem,
} from '@shared/components/research-kit';

import { ReasonDialogComponent } from '../../../components/reason-dialog/reason-dialog.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import {
  RiRailComponent,
  RiRefComponent,
  RiStaleComponent,
  type RiHint,
  type RiProvenance,
} from '../../components/ri-kit';
import { RiIdentityKeysComponent } from '../../components/ri-identity-keys/ri-identity-keys.component';
import { evidenceLabel, evidenceTone } from '../../model/ri-logic';
import { SEALED_BADGE, visibleToViewer } from '../../model/ri-judgment';
import {
  INTEL,
  crumb,
  related,
  relatedRows,
  riRoute,
  riTrail,
  type RiRelated,
} from '../../model/ri-links';
import { relationGroups } from '../../model/ri-memory';
import { riState } from '../../model/ri-states';
import { capText } from '../../model/ri-url';
import { numbersText, priorityText } from '../../model/ri-view-memory';
import { countOf, type FindingTotals, type RiPage } from '../../types/ri-totals.types';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService, RiMemoryApiService } from '../../services/ri-api.service';
import type {
  ResearchFindingSummary,
  ResearchInvestigation,
  ResearchLink,
  ResearchQuestion,
} from '../../types/ri.types';

/** The engine caps the question's sub-lists at this many rows per read. */
const CAP = 50;

/**
 * One research question (engine wave A2): the decision it serves, competing explanations, the stop rule, the decision
 * rule declared before results, decision records (with dissent), where each planned thing went (plan lifecycle), its
 * findings, investigations (B1) and links. Closing is an optional human action (intel.review) — the loop closes
 * questions by their stop rule on its own.
 */
@Component({
  selector: 'app-ri-question-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    ReasonDialogComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RkTimelineComponent,
    RiIdentityKeysComponent,
    RiRailComponent,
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
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .plain-list {
        margin: 0;
        padding-left: 18px;
      }
      .plain-list li {
        margin: 2px 0;
        overflow-wrap: anywhere;
      }
      .rule-line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 8px;
        margin: 0 0 8px;
      }
      .keys {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin: 0 0 8px;
      }
      .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      td.wrap {
        min-width: 220px;
        overflow-wrap: anywhere;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .cap {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .plan {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .plan li {
        padding: 5px 0;
        border-top: 1px solid var(--rk-hairline);
        overflow-wrap: anywhere;
      }
      .plan li:first-child {
        border-top: 0;
      }
      tr.contra {
        background: color-mix(in srgb, var(--rk-tone-bad) var(--rk-tint, 11%), transparent);
      }
      .group h4 {
        margin: 8px 0 4px;
        font-size: 12.5px;
        font-weight: 650;
      }
      .group.contra h4 {
        color: var(--rk-tone-bad);
      }
      .need {
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    @if (shownState().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="6" label="Loading the question…" />
        <rk-skeleton shape="facts" [count]="8" />
      </div>
    } @else if (!question()) {
      <rk-state
        [panel]="shownState()"
        [title]="shownState().status === 'notFound' ? 'Hidden from you or does not exist' : null"
        (retry)="load()"
      />
    }

    @if (question(); as x) {
      <rk-page-shell
        [trail]="trail()"
        [eyebrow]="'Question #' + x.id + ' · ' + statusLabel(x.status)"
        [title]="x.title"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Question at a glance"
        [asOf]="readAt()"
        [source]="'recorded ' + stamp(x.createdAtUtc) + ' by ' + x.createdByActor"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-question-main"
      >
        <ng-container rkStatus>
          <span data-testid="ri-question-status"
            ><rk-chip [state]="riState('question', x.status)"
          /></span>
          @if (x.decisionRule?.declaredBeforeResults) {
            <rk-chip tone="ok" label="Rule declared before results" />
          } @else {
            <rk-chip
              tone="warn"
              label="No rule declared before results"
              hint="Findings of this question stay exploratory."
            />
          }
          @if (x.sealedForEvaluation) {
            <rk-chip tone="warn" label="Sealed" [hint]="sealedBadge" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="refresh()" />
          @if (x.status !== 'Closed' && canReview()) {
            <button
              type="button"
              class="btn btn-sm"
              data-testid="ri-question-close"
              (click)="openClose()"
            >
              Close the question…
            </button>
          }
        </ng-container>
        <p rkLede class="lede">
          The decision it serves: <strong>{{ x.decision }}</strong> (owner {{ x.decisionOwner }}).
          The loop closes questions by their stop rule; closing here is optional.
        </p>

        <ng-container rkNotice>
          @if (notice(); as n) {
            <p
              [class]="'notice notice--' + n.tone"
              [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
              data-testid="ri-question-notice"
            >
              <span>{{ n.tone === 'bad' ? '■' : n.tone === 'warn' ? '▲' : '●' }} {{ n.text }}</span>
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
          @if (x.sealedForEvaluation) {
            <p class="notice notice--warn" role="note" data-testid="ri-sealed-badge">
              <span
                >▲ Sealed for evaluation — visible only to intel.admin. Agents and other people
                cannot see it, and it is counted nowhere else.</span
              >
            </p>
          }
          @if (x.status !== 'Closed' && !canReview()) {
            <p class="need">
              Closing a question needs <code>intel.review</code> (granted by an organisation
              administrator in Roles).
            </p>
          }
          <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="refresh()" />
        </ng-container>

        <div class="pair">
          <rk-section
            title="Decision rule"
            hint="Declared before any result, the rule — not the LLM — decides each finding's evidence state."
            testId="ri-question-rule"
          >
            @if (x.decisionRule; as r) {
              <p class="rule-line">
                <rk-chip
                  [tone]="r.declaredBeforeResults ? 'ok' : 'warn'"
                  [label]="
                    r.declaredBeforeResults
                      ? 'declared before results'
                      : 'NOT declared before results — findings stay exploratory'
                  "
                />
                <span
                  >Combine:
                  <strong>{{ r.combine === 'any' ? 'any criterion' : 'all criteria' }}</strong> ({{
                    r.combine
                  }})</span
                >
                @if (x.decisionRuleDeclaredAtUtc) {
                  <span class="muted">declared {{ stamp(x.decisionRuleDeclaredAtUtc) }}</span>
                }
                @if (r.source) {
                  <span>source <app-ri-ref [ref]="r.source" /></span>
                }
              </p>
              @if (r.criteria.length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Decision rule criteria table"
                >
                  <table class="rk-table">
                    <caption class="sr-only"> Decision rule criteria </caption>
                    <thead>
                      <tr>
                        <th scope="col">Criterion</th>
                        <th scope="col">Rule</th>
                        <th scope="col">Description</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (c of r.criteria; track c.label) {
                        <tr>
                          <th scope="row">{{ c.label }}</th>
                          <td>
                            <code>{{ c.label }} {{ c.op }} {{ c.threshold }}</code>
                          </td>
                          <td class="wrap">{{ c.description ?? '—' }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            } @else {
              <rk-state
                status="empty"
                [compact]="true"
                title="No decision rule declared"
                message="Findings of this question can only be exploratory."
              />
            }
          </rk-section>

          <rk-section
            title="Competing explanations"
            [count]="x.competingExplanations.length"
            countNoun="explanations"
          >
            <p class="keys">
              <span class="k">Identity keys</span>
              <span data-testid="ri-question-keys"
                ><app-ri-identity-keys [keys]="x.identityKeys"
              /></span>
            </p>
            <ul class="plain-list">
              @for (c of x.competingExplanations; track c) {
                <li>{{ c }}</li>
              } @empty {
                <li class="muted">None recorded.</li>
              }
            </ul>
          </rk-section>
        </div>

        <rk-section
          title="Findings"
          [count]="x.findingCount"
          countNoun="findings"
          hint="Current versions, newest first, with the evidence state the rules gave each."
          [flush]="findingRows().length > 0"
        >
          @if (findings().status === 'loading') {
            <rk-skeleton shape="table" [count]="4" label="Reading the findings…" />
          }
          <rk-state [panel]="findings()" emptyText="No findings yet." (retry)="loadFindings()" />
          @if (findingRows().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Findings of this question table"
            >
              <table class="rk-table" data-testid="ri-question-findings">
                <caption class="sr-only"> Findings of this question </caption>
                <thead>
                  <tr>
                    <th scope="col">Finding</th>
                    <th scope="col">Statement</th>
                    <th scope="col">Evidence</th>
                    <th scope="col" class="num">Numbers</th>
                    <th scope="col">Dependencies</th>
                    <th scope="col">Recorded (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (f of findingRows(); track f.id) {
                    <tr>
                      <th scope="row">
                        <a [routerLink]="route('finding', f.id)">#{{ f.id }}</a>
                        <div class="sub">v{{ f.version }}{{ f.isCurrent ? '' : ' · earlier' }}</div>
                        @if (f.sealedForEvaluation) {
                          <rk-chip
                            tone="warn"
                            size="sm"
                            label="Sealed"
                            [hint]="sealedBadge"
                            data-testid="ri-sealed-badge"
                          />
                        }
                      </th>
                      <td class="wrap">{{ f.statement }}</td>
                      <td><rk-chip [state]="riState('evidence', f.evidenceState)" size="sm" /></td>
                      <td class="num">{{ numbers(f) }}</td>
                      <td
                        ><rk-chip [state]="riState('dependency', f.dependencyStatus)" size="sm"
                      /></td>
                      <td>{{ stamp(f.createdAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @if (findingsCap(); as c) {
            <p class="cap" data-testid="ri-question-findings-cap">{{ c }}</p>
          }
        </rk-section>

        <rk-section
          title="Investigations"
          [count]="investigations().data ? investigations().data!.pager.totalItemCount : null"
          countNoun="investigations"
          hint="What the loop opened to answer this question."
          [flush]="(investigations().data?.data?.length ?? 0) > 0"
        >
          @if (investigations().status === 'loading') {
            <rk-skeleton shape="table" [count]="3" label="Reading the investigations…" />
          }
          <rk-state
            [panel]="investigations()"
            [title]="
              investigations().status === 'notFound' ? 'Hidden from you or does not exist' : null
            "
            emptyText="No investigation yet."
            (retry)="loadInvestigations()"
          />
          @if (investigations().data?.data; as rows) {
            @if (rows.length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Investigations table"
              >
                <table class="rk-table" data-testid="ri-question-investigations">
                  <caption class="sr-only"> Investigations of this question </caption>
                  <thead>
                    <tr>
                      <th scope="col">Investigation</th>
                      <th scope="col">Title</th>
                      <th scope="col">Stage</th>
                      <th scope="col">Outcome</th>
                      <th scope="col">Track</th>
                      <th scope="col" class="num">Iteration</th>
                      <th scope="col">Updated (UTC)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (i of rows; track i.id) {
                      <tr>
                        <th scope="row">
                          <a [routerLink]="route('investigation', i.id)">#{{ i.id }}</a>
                        </th>
                        <td class="wrap">{{ i.title }}</td>
                        <td><rk-chip [state]="riState('stage', i.stage)" size="sm" /></td>
                        <td>
                          <rk-chip
                            [state]="riState('investigationOutcome', i.outcome)"
                            size="sm"
                            [hint]="i.outcomeReason"
                          />
                        </td>
                        <td>{{ i.track }}</td>
                        <td class="num">{{ i.iteration }}</td>
                        <td>{{ stamp(i.updatedAtUtc) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (investigationsCap(); as c) {
                <p class="cap">{{ c }}</p>
              }
            }
          }
        </rk-section>

        <div class="pair">
          <rk-section
            title="Decisions"
            [count]="x.decisions.length"
            countNoun="decisions"
            hint="Every recorded decision on this question, in order — dissent is kept beside it."
          >
            <div data-testid="ri-question-decisions">
              <rk-timeline [items]="decisionItems()" emptyText="No decisions recorded yet." />
            </div>
          </rk-section>

          <rk-section
            title="Plan lifecycle"
            [count]="x.planLifecycle.length"
            countNoun="planned items"
            hint="Where each planned thing went, ending in its final state."
          >
            @if (x.planLifecycle.length) {
              <ul class="plan" data-testid="ri-question-plan">
                @for (pl of x.planLifecycle; track pl.subject) {
                  <li>
                    <strong>{{ pl.subject }}</strong>: {{ pl.stages.join(' → ') }} →
                    <strong>{{ pl.final }}</strong>
                  </li>
                }
              </ul>
            } @else {
              <p class="muted">Nothing planned yet.</p>
            }
          </rk-section>
        </div>

        <rk-section
          title="Links"
          [count]="links().data ? links().data!.length : null"
          countNoun="links"
          [tone]="contradicting() > 0 ? 'bad' : null"
          hint="Records this question is linked to — contradictions first, never merged."
        >
          <rk-state [panel]="links()" emptyText="No links recorded." (retry)="loadLinks()" />
          @for (g of groups(); track g.relation) {
            <div class="group" [class.contra]="g.contradicts">
              <h4>{{ relationLabel(g.relation) }} ({{ g.items.length }})</h4>
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                [attr.aria-label]="relationLabel(g.relation) + ' links table'"
              >
                <table class="rk-table">
                  <caption class="sr-only"> {{ relationLabel(g.relation) }} links </caption>
                  <thead>
                    <tr>
                      <th scope="col">Direction</th>
                      <th scope="col">Record</th>
                      <th scope="col">Note</th>
                      <th scope="col">By</th>
                      <th scope="col">Linked (UTC)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of g.items; track r.linkId) {
                      <tr [class.contra]="g.contradicts">
                        <td>{{ r.direction === 'out' ? 'this →' : '← to this' }}</td>
                        <th scope="row">
                          @if (r.target.route; as rt) {
                            <a [routerLink]="rt">{{ r.target.text }}</a>
                          } @else {
                            {{ r.target.text }}
                          }
                        </th>
                        <td class="wrap">{{ r.note ?? '—' }}</td>
                        <td>{{ r.createdByActor }}</td>
                        <td>{{ linkedAt(r.linkId) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          }
        </rk-section>

        <ng-container rkRail>
          <app-ri-rail
            [related]="relatedRows()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-question-rail"
          >
            <p class="need">
              <a
                [routerLink]="relatedWork"
                [queryParams]="{ subjectKind: 'question', subjectId: x.id }"
                data-testid="ri-question-related"
                >Related earlier work →</a
              >
            </p>
          </app-ri-rail>
        </ng-container>
      </rk-page-shell>
    }

    <app-rs-reason-dialog
      [open]="closing()"
      title="Close this question"
      message="The question is closed with your reason; a decision record is written and open investigations stop at their next step. The loop can open a new question; this one is not reopened."
      confirmLabel="Close question"
      [max]="1000"
      [focusCancel]="true"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="close($event)"
      (cancelled)="closing.set(busy())"
    />
  `,
})
export class RiQuestionDetailPageComponent implements OnInit {
  private readonly memory = inject(RiMemoryApiService);
  private readonly agents = inject(RiAgentsApiService);
  private readonly auth = inject(AuthService);
  private readonly route$ = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly evidenceTone = evidenceTone;
  readonly evidenceLabel = evidenceLabel;
  readonly riState = riState;
  readonly sealedBadge = SEALED_BADGE;
  readonly relatedWork = [INTEL, 'related'];

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchQuestion>>(IDLE);
  readonly isAdmin = computed(() => this.auth.hasPermission('intel.admin'));
  /** A sealed record reaching a viewer without intel.admin reads exactly like the engine's -14 (missing or invisible). */
  readonly shownState = computed<PanelState<unknown>>(() => {
    const s = this.state();
    return s.data?.sealedForEvaluation && !this.isAdmin()
      ? { status: 'notFound', data: null, message: 'Question not found.' }
      : s;
  });
  readonly question = computed(() => {
    const q = this.state().data;
    return q && (!q.sealedForEvaluation || this.isAdmin()) ? q : null;
  });
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly canReview = computed(() => this.auth.hasPermission('intel.review'));
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly findings = signal<PanelState<RiPage<ResearchFindingSummary, FindingTotals>>>(IDLE);
  /** Defence in depth (FR-26): a sealed finding renders only for intel.admin (the engine already removed it otherwise). */
  readonly findingRows = computed(() =>
    visibleToViewer(
      this.findings().data?.data ?? [],
      this.isAdmin(),
      (f) => !!f.sealedForEvaluation,
    ),
  );
  readonly investigations = signal<PanelState<PagedData<ResearchInvestigation>>>(IDLE);
  readonly links = signal<PanelState<ResearchLink[]>>(IDLE);
  readonly groups = computed(() => relationGroups(this.links().data ?? [], 'Question', this.id()));
  readonly contradicting = computed(
    () => this.groups().find((g) => g.contradicts)?.items.length ?? 0,
  );

  readonly closing = signal(false);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);

  readonly findingsCap = computed(() => {
    const d = this.findings().data;
    if (!d) return null;
    const total = d.pager.totalItemCount;
    return total > d.data.length
      ? `${d.data.length} of ${total} findings shown — the newest ${CAP}.`
      : capText(d.data.length, CAP, 'findings');
  });
  readonly investigationsCap = computed(() => {
    const d = this.investigations().data;
    if (!d) return null;
    const total = d.pager.totalItemCount;
    return total > d.data.length
      ? `${d.data.length} of ${total} investigations shown — the newest ${CAP}.`
      : null;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const x = this.question();
    if (!x) return [];
    return riTrail([crumb('programme', x.programmeId)], { kind: 'question', label: `#${x.id}` });
  });

  readonly facts = computed<RkFact[]>(() => {
    const x = this.question();
    if (!x) return [];
    return [
      { label: 'Decision it serves', value: x.decision, wide: true },
      { label: 'Decision owner', value: x.decisionOwner },
      {
        label: 'Priority',
        value: priorityText(x.priority),
        aside: 'on −100…100',
        hint: 'The engine ranks questions on −100…100; higher first.',
      },
      {
        label: 'Programme',
        value: x.programmeId ? `#${x.programmeId}` : null,
        route: x.programmeId ? (riRoute('programme', x.programmeId) ?? undefined) : undefined,
        empty: 'none',
      },
      { label: 'Stop rule', value: x.stopRule, empty: 'none declared', wide: true },
      { label: 'Created', value: utcStamp(x.createdAtUtc), aside: `by ${x.createdByActor}` },
      {
        label: 'Closed',
        value: x.closedAtUtc ? utcStamp(x.closedAtUtc) : null,
        aside: x.closedReason ?? undefined,
        empty: 'open',
      },
      {
        label: 'Import candidate',
        value: x.importCandidateId ? `#${x.importCandidateId}` : null,
        route: x.importCandidateId
          ? (riRoute('importCandidate', x.importCandidateId) ?? undefined)
          : undefined,
        empty: 'not imported',
        hint: 'The ledger import this question was accepted from.',
      },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const x = this.question();
    if (!x) return [];
    // Engine gaps/ri: per evidence state over EVERY finding of the question visible to you (the engine's totals).
    const t = this.findings().data?.totals ?? null;
    const n = (st: string) => (t ? countOf(t.byEvidenceState, st) : null);
    const inv = this.investigations().data?.data ?? [];
    const open = inv.filter(
      (i) => !i.closedAtUtc && i.stage !== 'Closed' && i.stage !== 'Stopped',
    ).length;
    const of = t ? 'visible to you, all pages' : 'not counted by the engine';
    return [
      { label: 'Findings', value: x.findingCount, caption: 'recorded on this question' },
      { label: 'Supported', value: n('SupportedInScope'), caption: of },
      { label: 'Rejected', value: n('RejectedInScope'), caption: `${of} — a result, not an error` },
      {
        label: 'Inconclusive',
        value: n('Inconclusive'),
        caption: of,
        tone: (n('Inconclusive') ?? 0) > 0 ? 'warn' : undefined,
      },
      {
        label: 'Investigations',
        value: this.investigations().data ? inv.length : null,
        caption: this.investigations().data
          ? `${open} open · ${inv.length - open} closed`
          : 'not read',
      },
      { label: 'Decisions', value: x.decisions.length, caption: 'recorded' },
      {
        label: 'Links',
        value: this.links().data ? this.links().data!.length : null,
        caption: `${this.contradicting()} contradicting`,
        tone: this.contradicting() > 0 ? 'bad' : undefined,
      },
    ];
  });

  readonly decisionItems = computed<RkTimelineItem[]>(() => {
    const x = this.question();
    if (!x) return [];
    return [...x.decisions]
      .sort((a, b) => a.sequence - b.sequence)
      .map((d): RkTimelineItem => {
        const parts: string[] = [];
        if (d.reason) parts.push(d.reason);
        if (d.dissent?.length) parts.push(`Dissent: ${d.dissent.join('; ')}`);
        if (d.sourceAnchor) parts.push(`source ${d.sourceAnchor}`);
        return {
          id: d.id,
          at: d.atUtc,
          kind: `#${d.sequence} · ${d.stage}`,
          title: `${d.decision}${d.subject ? ` (${d.subject})` : ''} — by ${d.decidedBy}`,
          tone: d.dissent?.length ? 'warn' : 'info',
          detail: parts.join(' · ') || null,
        };
      });
  });

  readonly relatedRows = computed<RiRelated[]>(() => {
    const x = this.question();
    if (!x) return [];
    return relatedRows([
      related('programme', x.programmeId, 'its programme'),
      {
        kind: 'Decision',
        label: 'Every version of the decision',
        route: [INTEL, 'decisions', `question:${x.id}`],
      },
      {
        kind: 'Boundary checks',
        label: 'Checks on this question',
        route: [INTEL, 'boundary-checks'],
        query: { questionId: x.id },
      },
      {
        kind: 'Dependencies',
        label: 'What depends on this',
        route: [INTEL, 'dependencies'],
        query: { kind: 'Question', id: x.id },
      },
      {
        kind: 'Method decisions',
        label: 'Recorded decisions',
        route: [INTEL, 'method', 'decisions'],
      },
      related('importCandidate', x.importCandidateId, 'imported from'),
      typeof x.decisionRule?.source === 'string' && /^registration:\d+$/.test(x.decisionRule.source)
        ? related('registration', Number(x.decisionRule.source.split(':')[1]), 'rule source')
        : null,
    ]);
  });

  readonly hints = computed<RiHint[]>(() => {
    const x = this.question();
    if (!x) return [];
    const out: RiHint[] = [];
    if (!x.decisionRule?.declaredBeforeResults)
      out.push({
        tone: 'warn',
        text: 'No decision rule was declared before results: its findings can only be exploratory.',
      });
    if (this.contradicting() > 0)
      out.push({
        tone: 'bad',
        text: `${count(this.contradicting(), 'record')} contradict${this.contradicting() === 1 ? 's' : ''} this question's line of work — kept, never merged.`,
      });
    if (x.status === 'Closed')
      out.push({
        tone: 'neutral',
        text: `Closed${x.closedReason ? `: ${x.closedReason}` : ''}. New evidence opens a new question.`,
      });
    else
      out.push({
        tone: 'info',
        text: `${riState('question', x.status).label}. The loop closes it by its stop rule; nothing waits for you.`,
      });
    if (x.decisions.some((d) => d.dissent?.length))
      out.push({
        tone: 'warn',
        text: 'A recorded decision carries dissent — read it beside the decision.',
      });
    return out.slice(0, 3);
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const x = this.question();
    if (!x) return [];
    return [
      { key: 'record', label: `#${x.id}`, mono: true },
      { key: 'created', label: utcStamp(x.createdAtUtc) },
      { key: 'by', label: x.createdByActor },
      { key: 'findings', label: num(x.findingCount) },
    ];
  });

  ngOnInit(): void {
    const sub = this.route$.paramMap.subscribe((m) => {
      this.id.set(Number(m.get('id')));
      this.load();
      this.loadFindings();
      this.loadInvestigations();
      this.loadLinks();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const a = merge(this.activity.changes('findings'), this.activity.changes('agents')).subscribe(
        () => {
          if (!this.closing()) this.refresh();
        },
      );
      this.destroyRef.onDestroy(() => a.unsubscribe());
    }
  }

  statusLabel(s: string): string {
    return riState('question', s).label;
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  numbers(f: ResearchFindingSummary): string {
    return numbersText(f.verifiedNumbers, f.suppressedNumbers);
  }

  route(kind: string, id: number) {
    return riRoute(kind, id);
  }

  relationLabel(r: string): string {
    return riState('linkRelation', r).label;
  }

  linkedAt(linkId: number): string {
    return utcStamp(this.links().data?.find((l) => l.id === linkId)?.createdAtUtc);
  }

  keys(x: ResearchQuestion): string[] {
    return (x.identityKeys ?? '').split(/\s+/).filter(Boolean);
  }

  private valid(): boolean {
    return Number.isInteger(this.id()) && this.id() > 0;
  }

  /** Re-reads everything quietly: rows stay, a failure says "could not refresh". */
  refresh(): void {
    this.refreshError.set(null);
    this.load(true);
    this.loadFindings(true);
    this.loadInvestigations(true);
    this.loadLinks(true);
  }

  load(quiet = false): void {
    if (!this.valid()) {
      this.state.set({ status: 'notFound', data: null, message: 'Not a question id.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || !this.question()) this.state.set(LOADING);
    this.memory.question(this.id()).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The question could not be read.');
        if (quiet && s.status !== 'ready' && this.question()) {
          this.refreshError.set(s.message ?? 'The question could not be read.');
          return;
        }
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (quiet && this.question()) {
          this.refreshError.set(failureState(e, 'The question could not be read.').message ?? null);
          return;
        }
        this.state.set(failureState(e, 'The question could not be read.'));
      },
    });
  }

  loadFindings(quiet = false): void {
    if (!this.valid()) return;
    this.read(
      this.memory.findings({ questionId: this.id(), currentOnly: true, itemCountPerPage: CAP }),
      this.findings,
      'The findings could not be read.',
      quiet,
    );
  }

  loadInvestigations(quiet = false): void {
    if (!this.valid()) return;
    this.read(
      this.agents.investigations({ questionId: this.id(), itemCountPerPage: CAP }),
      this.investigations,
      'The investigations could not be read.',
      quiet,
    );
  }

  loadLinks(quiet = false): void {
    if (!this.valid()) return;
    this.read(
      this.memory.links('Question', this.id()),
      this.links,
      'The links could not be read.',
      quiet,
    );
  }

  private read<T>(
    call: Observable<ResponseData<T>>,
    target: WritableSignal<PanelState<T>>,
    fallback: string,
    quiet = false,
  ): void {
    if (!quiet || !target().data) target.set(LOADING);
    call.subscribe({
      next: (r) => {
        const s = envelopeState(r, fallback, (d) =>
          Array.isArray(d) ? d.length === 0 : !((d as PagedData<unknown>)?.data?.length ?? 0),
        );
        if (quiet && s.status !== 'ready' && s.status !== 'empty' && target().data) {
          this.refreshError.set(s.message ?? fallback);
          return;
        }
        target.set(s);
      },
      error: (e: unknown) => {
        if (quiet && target().data) {
          this.refreshError.set(failureState(e, fallback).message ?? null);
          return;
        }
        target.set(failureState(e, fallback));
      },
    });
  }

  openClose(): void {
    this.dialogError.set(null);
    this.closing.set(true);
  }

  close(reason: string): void {
    const id = this.id();
    this.busy.set(true);
    this.dialogError.set(null);
    this.memory.closeQuestion(id, reason).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.closing.set(false);
          this.notice.set({
            tone: 'warn',
            text: r.message ?? 'Sent for a second approver; nothing changed yet.',
          });
          return;
        }
        if (!r.status) {
          this.dialogError.set(r.message ?? 'Closing was refused.');
          return;
        }
        this.closing.set(false);
        this.notice.set({ tone: 'ok', text: r.message ?? 'Question closed.' });
        this.load(true);
        // "Open investigations stop at their next step": re-read them so the list says so.
        this.loadInvestigations(true);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.dialogError.set(writeFailure(e, 'Closing was refused.').message);
      },
    });
  }
}
