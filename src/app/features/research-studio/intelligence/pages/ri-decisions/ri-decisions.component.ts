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
  RkSplitViewComponent,
  RkStateComponent,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import { LOADING, envelopeState, failureState, type PanelState } from '../../../model/panel-state';

import {
  RiDocFactsComponent,
  RiPagerComponent,
  RiRailComponent,
  RiRefComponent,
  RiStaleComponent,
  type RiHint,
} from '../../components/ri-kit';
import { INTEL, crumb, related, relatedRows, riTrail, type RiRelated } from '../../model/ri-links';
import { summaryHistories } from '../../model/ri-stopping';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { newest, subjectLabel } from '../../model/ri-view-stops';
import type { DecisionSummaryTotals, RiPage } from '../../types/ri-totals.types';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiStoppingApiService } from '../../services/ri-stopping-api.service';
import type { ResearchDecisionSummary } from '../../types/ri-stopping.types';

const PAGE = 50;

/**
 * Versioned decision summaries (FR-30, `GET decision-summaries/list`, intel.read): one current version per subject
 * (`investigation:{id}` or a catalogued key), written at every stop, reopening and invalidation. A recompute writes v+1
 * and marks the old one not current — never edited — so every version is shown with what it said, why it changed, and
 * the evidence it rests on (`basis`). `/decisions` is the table of decisions (current by default, paged, filters in the
 * URL; a row opens why / competing explanation / unknown / basis beside the list); `/decisions/:subject` is ONE subject
 * (the briefing's Decisions links land here): its current decision leads, then every version newest first. Read only.
 */
@Component({
  selector: 'app-ri-decisions',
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
    RkSplitViewComponent,
    RkStateComponent,
    RiDocFactsComponent,
    RiPagerComponent,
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
      .lede strong {
        color: var(--text-primary);
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 6px 10px;
      }
      .filters label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .filters label.check {
        flex-direction: row;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: var(--text-primary);
      }
      .filters .input {
        width: auto;
        max-width: 100%;
      }
      .cell-sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .w-text {
        min-width: 220px;
      }
      tr.sel {
        background: var(--rk-surface-hover);
      }
      .change {
        font-weight: 600;
      }
      .hist {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .hist > li {
        position: relative;
        padding: 10px 0 10px 18px;
        border-top: 1px solid var(--rk-hairline);
      }
      .hist > li:first-child {
        border-top: 0;
        padding-top: 0;
      }
      .hist > li::before {
        content: '';
        position: absolute;
        left: 3px;
        top: 16px;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--rk-tone-neutral, var(--text-tertiary));
      }
      .hist > li:first-child::before {
        top: 6px;
      }
      .hist > li.cur::before {
        background: var(--rk-tone-ok);
      }
      .vhead {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 8px;
        margin: 0 0 4px;
      }
      .vhead h4 {
        margin: 0;
        font-size: 13px;
        font-weight: 650;
      }
      .when {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .m0 {
        margin: 0;
      }
      .dgrid {
        display: grid;
        gap: 8px;
      }
      .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    @if (subjectMode()) {
      <!-- ───────── one subject ───────── -->
      @if (state().status === 'loading') {
        <div data-testid="rs-panel-loading">
          <rk-skeleton shape="facts" [count]="6" label="Loading the decision…" />
          <rk-skeleton shape="table" [count]="3" />
        </div>
      } @else if (!current() && !histories().length) {
        <rk-page-shell
          [eyebrow]="'Decision · ' + subject"
          [title]="subjectText()"
          [trail]="subjectTrail()"
        >
          <ng-container rkActions>
            <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          </ng-container>
          <rk-state
            [panel]="state().status === 'empty' ? { status: 'notFound', message: null } : state()"
            [title]="hiddenOrMissing() ? 'Hidden from you or does not exist' : null"
            [message]="
              hiddenOrMissing()
                ? 'No decision summary for ' + subject + ' is visible to you.'
                : null
            "
            (retry)="load()"
          />
          <p class="cell-sub"><a [routerLink]="[intel, 'decisions']">All decisions</a></p>
        </rk-page-shell>
      } @else {
        @let cur = current();
        <rk-page-shell
          [eyebrow]="'Decision · ' + subject"
          [title]="cur?.decision ?? subjectText()"
          [trail]="subjectTrail()"
          [facts]="currentFacts()"
          [factColumns]="3"
          [asOf]="readAt()"
          [source]="'engine decision summaries · ' + versionCount() + ' version(s)'"
          [rail]="true"
          testId="ri-dec-one"
        >
          <ng-container rkStatus>
            @if (cur) {
              <rk-chip tone="ok" [label]="'current v' + cur.version" />
            } @else {
              <rk-chip tone="warn" label="no current version visible" />
            }
            <rk-chip kind="count" [label]="versionCount() + ' versions'" />
          </ng-container>
          <ng-container rkActions>
            <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          </ng-container>
          <p rkLede class="lede">
            @if (cur) {
              What would change this decision: <strong>{{ cur.whatWouldChange }}</strong>.
            }
            A recompute adds a version, never edits one; research decides on its own.
          </p>
          <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />

          @if (cur) {
            <rk-section
              title="Basis"
              hint="The evidence the current decision rests on, as the engine recorded it."
            >
              <app-ri-doc-facts
                [doc]="cur.basis"
                emptyText="No basis recorded."
                rawLabel="As recorded (basis)"
                testId="ri-dec-basis"
              />
            </rk-section>
          }

          @for (h of histories(); track h.subjectKey) {
            <rk-section
              title="History"
              [count]="h.versions.length"
              countNoun="versions"
              hint="Newest first. Each version says why it replaced the one before."
              [attr.data-testid]="'ri-dec-subject-' + h.subjectKey"
            >
              <ol class="hist" aria-label="Versions, newest first">
                @for (v of h.versions; track v.id) {
                  <li [class.cur]="v.isCurrent">
                    <article
                      [attr.data-testid]="'ri-dec-version-' + v.id"
                      [attr.aria-label]="h.subjectKey + ' version ' + v.version"
                    >
                      <div class="vhead">
                        <h4>v{{ v.version }} · {{ v.reason }}</h4>
                        @if (v.isCurrent) {
                          <rk-chip tone="ok" label="current" size="sm" />
                        } @else {
                          <rk-chip tone="neutral" label="superseded" size="sm" />
                        }
                        @if (v.supersedesSummaryId) {
                          <span class="when">replaces summary #{{ v.supersedesSummaryId }}</span>
                        }
                        <span class="when">{{ stamp(v.computedAtUtc) }}</span>
                      </div>
                      <p class="m0">{{ v.decision }}</p>
                      <p class="m0 cell-sub">
                        What would change it:
                        <span class="change" data-testid="ri-dec-change">{{
                          v.whatWouldChange
                        }}</span>
                      </p>
                      @if (v.stopRecordId) {
                        <p class="m0 cell-sub">
                          Written by <app-ri-ref kind="stop" [id]="v.stopRecordId" />
                        </p>
                      }
                    </article>
                  </li>
                }
              </ol>
            </rk-section>
          }

          <ng-container rkRail>
            <app-ri-rail
              [related]="subjectLinks()"
              [hints]="subjectHints()"
              testIdPrefix="ri-dec"
            />
          </ng-container>
        </rk-page-shell>
      }
    } @else {
      <!-- ───────── the list ───────── -->
      <rk-page-shell
        eyebrow="Research Intelligence · Decisions"
        title="Decision summaries"
        [kpis]="kpis()"
        kpiLabel="Decisions at a glance"
        [asOf]="readAt()"
        [source]="listSource()"
        testId="ri-dec-page"
      >
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(!!state().data)" />
        </ng-container>
        <p rkLede class="lede">
          Written at every stop, reopening and invalidation; a recompute adds a version, never edits
          one. Each decision names what would change it — research acts on its own.
        </p>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />

        <rk-section
          [title]="currentOnly ? 'Current decisions' : 'Every version'"
          [count]="total()"
          [countNoun]="currentOnly ? 'current decisions' : 'versions'"
          [flush]="rows().length > 0"
          hint="Open a row for why, the competing explanation, what is unknown and the basis."
        >
          <form
            rkToolbar
            class="filters"
            (ngSubmit)="apply()"
            aria-label="Filter decision summaries"
          >
            <label>
              Subject
              <input
                class="input"
                name="subject"
                size="16"
                [(ngModel)]="subject"
                placeholder="investigation:21"
                data-testid="ri-dec-subject"
              />
            </label>
            <label>
              Investigation id
              <input
                class="input"
                name="inv"
                size="8"
                inputmode="numeric"
                [(ngModel)]="investigation"
                data-testid="ri-dec-investigation"
              />
            </label>
            <label class="check">
              <input
                type="checkbox"
                name="current"
                [(ngModel)]="currentOnly"
                data-testid="ri-dec-current"
              />
              Current versions only
            </label>
            <button type="submit" class="btn btn-sm">Apply</button>
            @if (problem()) {
              <span class="small bad" role="alert">{{ problem() }}</span>
            }
          </form>

          @if (state().status === 'loading') {
            <rk-skeleton shape="table" [count]="6" label="Loading the decisions…" />
          } @else if (!rows().length) {
            <rk-state
              [panel]="state()"
              emptyText="No decision summary yet. One is written at every stop, reopening and invalidation."
              (retry)="load()"
            />
          } @else {
            <rk-split-view
              [open]="!!selected()"
              [title]="
                selected()
                  ? label(selected()!.subjectKey) + ' · v' + selected()!.version
                  : 'Decision'
              "
              eyebrow="Decision summary"
              testId="ri-dec-detail"
              (closed)="selected.set(null)"
            >
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Decision summaries table"
              >
                <table class="rk-table" data-testid="ri-dec-table">
                  <caption class="sr-only">
                    Decision summaries by subject, newest version first
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Subject</th>
                      <th scope="col" class="w-text">Decision</th>
                      <th scope="col" class="w-text">What would change it</th>
                      <th scope="col">Next action</th>
                      <th scope="col">Computed (UTC)</th>
                      <th scope="col">Related</th>
                      <th scope="col"><span class="sr-only">Details</span></th>
                    </tr>
                  </thead>
                  @for (h of histories(); track h.subjectKey) {
                    <tbody [attr.data-testid]="'ri-dec-subject-' + h.subjectKey">
                      @for (v of h.versions; track v.id; let first = $first) {
                        <tr
                          [attr.data-testid]="'ri-dec-version-' + v.id"
                          [class.sel]="selected()?.id === v.id"
                        >
                          <th scope="row">
                            @if (first) {
                              <a [routerLink]="[intel, 'decisions', h.subjectKey]">{{
                                label(h.subjectKey)
                              }}</a>
                            }
                            <div class="chips">
                              @if (v.isCurrent) {
                                <rk-chip tone="ok" [label]="'current v' + v.version" size="sm" />
                              } @else {
                                <rk-chip
                                  tone="neutral"
                                  [label]="'v' + v.version + ' superseded'"
                                  size="sm"
                                />
                              }
                            </div>
                            @if (v.supersedesSummaryId) {
                              <div class="cell-sub">replaces #{{ v.supersedesSummaryId }}</div>
                            }
                          </th>
                          <td>{{ v.decision }}</td>
                          <td class="change" data-testid="ri-dec-change">{{
                            v.whatWouldChange
                          }}</td>
                          <td>
                            @if (v.nextAction) {
                              {{ v.nextAction }}
                            } @else {
                              <span class="muted">none</span>
                            }
                          </td>
                          <td class="num">{{ stamp(v.computedAtUtc) }}</td>
                          <td>
                            <div class="chips">
                              @if (v.investigationId) {
                                <app-ri-ref kind="investigation" [id]="v.investigationId" />
                              }
                              @if (v.questionId) {
                                <app-ri-ref kind="question" [id]="v.questionId" />
                              }
                              @if (v.stopRecordId) {
                                <app-ri-ref kind="stop" [id]="v.stopRecordId" />
                              }
                            </div>
                          </td>
                          <td>
                            <button
                              type="button"
                              class="btn btn-sm"
                              [attr.aria-label]="'Why · ' + label(v.subjectKey) + ' v' + v.version"
                              (click)="selected.set(v)"
                            >
                              Why
                            </button>
                          </td>
                        </tr>
                      }
                    </tbody>
                  }
                </table>
              </div>
              <div rkDetail>
                @if (selected(); as v) {
                  <div class="dgrid" data-testid="ri-dec-why">
                    <div
                      ><span class="k">Decision</span><p class="m0">{{ v.decision }}</p></div
                    >
                    <div
                      ><span class="k">Why</span><p class="m0">{{ v.why }}</p></div
                    >
                    <div>
                      <span class="k">Competing explanation</span>
                      <p class="m0">{{ v.competingExplanation ?? 'none recorded' }}</p>
                    </div>
                    <div>
                      <span class="k">Unknown</span>
                      <p class="m0">{{ v.unknown ?? 'none recorded' }}</p>
                    </div>
                    <div>
                      <span class="k">Version reason</span>
                      <p class="m0">{{ v.reason }} · {{ stamp(v.computedAtUtc) }}</p>
                    </div>
                    <div>
                      <span class="k">Basis</span>
                      <app-ri-doc-facts
                        [doc]="v.basis"
                        [columns]="2"
                        emptyText="No basis recorded."
                        rawLabel="As recorded (basis)"
                      />
                    </div>
                    <p class="m0">
                      <a [routerLink]="[intel, 'decisions', v.subjectKey]"
                        >Every version of this decision</a
                      >
                    </p>
                  </div>
                }
              </div>
            </rk-split-view>
          }
          <div rkFooter>
            @if (rows().length) {
              <app-ri-pager
                [page]="page()"
                [size]="pageSize"
                [shown]="rows().length"
                [total]="total()"
                [busy]="loading()"
                label="Decision pages"
                testId="ri-dec-pager"
                (go)="goPage($event)"
              />
            }
          </div>
        </rk-section>
      </rk-page-shell>
    }
  `,
})
export class RiDecisionsPageComponent implements OnInit {
  private readonly api = inject(RiStoppingApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly pageSize = PAGE;
  readonly label = subjectLabel;

  subject = '';
  investigation = '';
  currentOnly = true;
  readonly subjectMode = signal(false);
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly selected = signal<ResearchDecisionSummary | null>(null);
  readonly state =
    signal<PanelState<RiPage<ResearchDecisionSummary, DecisionSummaryTotals>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? null);
  readonly histories = computed(() => summaryHistories(this.rows()));
  readonly current = computed(() => this.histories()[0]?.current ?? null);
  readonly versionCount = computed(() => this.histories()[0]?.versions.length ?? 0);

  /** KPIs over EVERY summary that matches the filters — the engine's totals (gaps/ri), never the rows shown. */
  readonly kpis = computed<RkKpi[]>(() => {
    if (!this.state().data) return [];
    const t = this.state().data?.totals ?? null;
    const over = t ? 'visible to you, all pages' : 'not counted by the engine';
    return [
      { label: 'Subjects', value: t ? t.subjects : null, caption: over },
      {
        label: this.currentOnly ? 'Current decisions' : 'Versions',
        value: this.total(),
        caption: 'visible to you',
      },
      { label: 'Current versions', value: t ? t.current : null, caption: over },
      {
        label: 'Recomputed',
        value: t ? t.recomputedLast7Days : null,
        unit: 'in 7 days',
        caption: over,
      },
      {
        label: 'With a next action',
        value: t ? t.currentWithNextAction : null,
        caption: `current · ${over}`,
      },
    ];
  });

  readonly listSource = computed(() => {
    const last = newest(this.rows().map((r) => r.computedAtUtc));
    return last
      ? `engine decision summaries · newest ${utcStamp(last)}`
      : 'engine decision summaries';
  });

  readonly hiddenOrMissing = computed(
    () => this.state().status === 'empty' || this.state().status === 'notFound',
  );
  readonly subjectText = computed(() => subjectLabel(this.subject));

  readonly subjectTrail = computed<RkCrumb[]>(() => {
    const m = /^investigation:(\d+)$/.exec(this.subject);
    const cur = this.current();
    return riTrail(
      [
        { kind: 'Decisions', label: 'All decisions', route: [INTEL, 'decisions'] },
        crumb('question', cur?.questionId ?? null),
        crumb('investigation', m ? Number(m[1]) : (cur?.investigationId ?? null)),
      ],
      { kind: 'decision', label: this.subject },
    );
  });

  readonly currentFacts = computed<RkFact[]>(() => {
    const v = this.current();
    if (!v) return [];
    return [
      { label: 'Why', value: v.why, wide: true },
      { label: 'Competing explanation', value: v.competingExplanation, empty: 'none recorded' },
      { label: 'Unknown', value: v.unknown, empty: 'none recorded' },
      { label: 'Next action', value: v.nextAction, empty: 'none' },
      { label: 'Computed', value: utcStamp(v.computedAtUtc), aside: v.reason },
      {
        label: 'Replaces',
        value: v.supersedesSummaryId ? `summary #${v.supersedesSummaryId}` : null,
        empty: 'first version',
      },
    ];
  });

  readonly subjectLinks = computed<RiRelated[]>(() => {
    const all = this.histories()[0]?.versions ?? [];
    const cur = this.current();
    const stops = [...new Set(all.map((v) => v.stopRecordId).filter((x): x is number => !!x))];
    const rows: (RiRelated | null)[] = [
      related('investigation', cur?.investigationId ?? all[0]?.investigationId ?? null),
      related('question', cur?.questionId ?? all[0]?.questionId ?? null),
      ...stops.map((s) => related('stop', s, 'wrote a version')),
      { kind: 'Decisions', label: 'All decisions', route: [INTEL, 'decisions'] },
    ];
    return relatedRows(rows);
  });

  readonly subjectHints = computed<RiHint[]>(() => {
    const h = this.histories()[0];
    if (!h) return [];
    const out: RiHint[] = [];
    if (h.current?.nextAction) out.push({ tone: 'info', text: `Next: ${h.current.nextAction}.` });
    if (h.versions.length > 1)
      out.push({
        tone: 'neutral',
        text: `Recomputed ${h.versions.length - 1} time(s); every earlier version is kept, not edited.`,
      });
    if (!h.current)
      out.push({ tone: 'warn', text: 'No current version is visible to you among those shown.' });
    return out;
  });

  ngOnInit(): void {
    const qp = this.route?.snapshot.queryParams ?? {};
    const inv = readInt(qp, 'investigationId');
    if (inv) this.investigation = String(inv);
    if (readStr(qp, 'all') === '1') this.currentOnly = false;
    if (readStr(qp, 'subject')) this.subject = readStr(qp, 'subject');
    this.page.set(readInt(qp, 'page', 1) ?? 1);
    if (this.route) {
      const sub = this.route.paramMap.subscribe((p) => {
        const subject = p.get('subject');
        this.subjectMode.set(!!subject);
        if (subject) {
          this.subject = subject;
          this.currentOnly = false; // one subject: its whole history
          this.page.set(1);
        }
        this.load();
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    } else {
      this.load();
    }
    if (this.activity) {
      const sub = this.activity
        .changes('stopping')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  apply(): void {
    this.page.set(1);
    this.selected.set(null);
    this.load();
  }

  goPage(p: number): void {
    this.page.set(p);
    this.selected.set(null);
    this.load();
  }

  load(quiet = false): void {
    const t = this.investigation.trim();
    if (t && !/^[1-9]\d*$/.test(t)) {
      this.problem.set('The investigation id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    if (!this.subjectMode() && this.router && this.route) {
      writeQuery(this.router, this.route, {
        subject: this.subject.trim() || null,
        investigationId: t || null,
        all: this.currentOnly ? null : '1',
        page: this.page() > 1 ? this.page() : null,
      });
    }
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api
      .summaries({
        investigationId: t ? Number(t) : null,
        subject: this.subject.trim() || null,
        currentOnly: this.currentOnly,
        currentPage: this.page(),
        itemCountPerPage: this.subjectMode() ? 100 : PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const s = envelopeState(
            r,
            'The engine refused the decision summaries.',
            (d) => !d?.data?.length,
          );
          if (quiet && this.state().data && s.status !== 'ready' && s.status !== 'empty') {
            this.refreshError.set(s.message ?? 'The engine refused the decision summaries.');
            return;
          }
          this.refreshError.set(null);
          this.state.set(s);
          this.readAt.set(s.data?.totals?.computedAtUtc ?? null);
        },
        error: (e) => {
          this.loading.set(false);
          const s = failureState<RiPage<ResearchDecisionSummary, DecisionSummaryTotals>>(
            e,
            'Could not load the decision summaries.',
          );
          if (quiet && this.state().data) {
            this.refreshError.set(s.message);
            return;
          }
          this.state.set(s);
        },
      });
  }
}
