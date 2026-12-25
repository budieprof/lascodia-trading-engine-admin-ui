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

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  duration,
  num,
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
import { RiRailComponent, RiStaleComponent } from '../../components/ri-kit';
import type { RiHint, RiProvenance } from '../../components/ri-kit';
import { designChecks, designDocument } from '../../model/ri-design';
import { INTEL, crumb, related, relatedRows, riTrail, type RiRelated } from '../../model/ri-links';
import { riState } from '../../model/ri-states';
import { objectRows } from '../../model/ri-view-design';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiDesignApiService } from '../../services/ri-design-api.service';
import type { ResearchDesign } from '../../types/ri-design.types';

/**
 * One RI-9 design record (`GET designs/{id}`, intel.read): the seven answers frozen before any Execute tool spends — the
 * mechanism, the decision and its current default, the precedent (or why there is none; hidden when the viewer may not see
 * it), the rivals and what each predicts, the discriminating observation, feasibility and cost, and the decision rule with
 * its outcome → action table — led by the engine's design checks (a failed check first). The document is agent output
 * (untrusted): text only, never markup. Read only.
 */
@Component({
  selector: 'app-ri-design-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiRailComponent,
    RiStaleComponent,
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
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      .k {
        margin: 10px 0 4px;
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
        <rk-skeleton shape="kpis" [count]="6" label="Loading the design record…" />
        <rk-skeleton shape="facts" [count]="8" />
      </div>
    } @else if (!state().data) {
      <rk-state
        [panel]="state()"
        [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
        (retry)="load()"
        emptyText="The engine returned nothing for this design."
      />
      <p class="small">
        <a [routerLink]="[intel, 'design']">All design and critique records</a>
      </p>
    }
    @if (state().data; as d) {
      @let s = d.summary;
      <rk-page-shell
        [eyebrow]="eyebrow()"
        [title]="s.title"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Design at a glance"
        [asOf]="readAt()"
        [source]="'engine record · updated ' + stamp(s.updatedAtUtc)"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-dd-summary"
      >
        <ng-container rkStatus>
          <span data-testid="ri-dd-status"
            ><rk-chip [state]="statusState()" [hint]="s.status"
          /></span>
          <rk-chip
            [tone]="s.feasible ? 'ok' : 'bad'"
            [label]="s.feasible ? 'Feasible' : 'Infeasible'"
          />
          <rk-chip [state]="precedentState()" />
          @if (checks().length) {
            <rk-chip
              [tone]="failedChecks() > 0 ? 'bad' : 'ok'"
              [label]="passedChecks() + ' of ' + checks().length + ' checks passed'"
            />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
        </ng-container>
        <p rkLede class="lede">
          @if (s.waitingFor) {
            <strong>Waiting for {{ s.waitingFor }}.</strong>
          }
          @if (s.statusReason) {
            {{ s.statusReason }}
          }
          What this trial was frozen to test and what each outcome would do — fixed before any
          Execute tool spent compute or history. Read only.
        </p>
        <ng-container rkNotice>
          <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load(true)" />
        </ng-container>

        <div class="sections">
          <rk-section
            title="Design checks"
            [count]="checks().length"
            countNoun="checks"
            hint="The engine's checks of the design; a failed check is listed first."
            [tone]="failedChecks() > 0 ? 'bad' : null"
            [flush]="checks().length > 0"
          >
            @if (checks().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Design checks table"
              >
                <table class="rk-table" data-testid="ri-dd-checks">
                  <caption class="sr-only"> Design checks, failed first </caption>
                  <thead>
                    <tr>
                      <th scope="col">Check</th>
                      <th scope="col">Result</th>
                      <th scope="col">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of sortedChecks(); track c.key) {
                      <tr>
                        <th scope="row"
                          ><code>{{ c.key }}</code></th
                        >
                        <td>
                          <rk-chip
                            [tone]="c.passed ? 'ok' : 'bad'"
                            [label]="c.passed ? 'passed' : 'failed'"
                            size="sm"
                          />
                        </td>
                        <td class="rk-wrap">{{ c.detail || '—' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <rk-state
                status="empty"
                [compact]="true"
                title="No check recorded"
                message="The engine records its checks when the design is frozen."
              />
            }
          </rk-section>

          @if (doc(); as doc) {
            <div class="sections" data-testid="ri-dd-document">
              <div class="pair">
                <rk-section
                  title="Mechanism & discriminating observation"
                  hint="As the Designer froze them (agent output, shown as text)."
                >
                  <rk-fact-grid [facts]="mechanismFacts()" [columns]="1" />
                </rk-section>
                <rk-section
                  title="Rivals"
                  [count]="doc.rivals?.length ?? 0"
                  countNoun="rivals"
                  hint="Competing explanations and what each predicts if the mechanism is absent."
                  [flush]="!!doc.rivals?.length"
                >
                  @if (doc.rivals?.length) {
                    <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Rivals table">
                      <table class="rk-table" data-testid="ri-dd-rivals">
                        <caption class="sr-only"> Rival explanations </caption>
                        <thead>
                          <tr>
                            <th scope="col">Explanation</th>
                            <th scope="col">Predicts if the mechanism is absent</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (r of doc.rivals!; track $index) {
                            <tr>
                              <th scope="row" class="rk-wrap">{{ r.explanation ?? '—' }}</th>
                              <td class="rk-wrap">{{
                                r.predictionIfMechanismAbsent ?? 'not stated'
                              }}</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  } @else {
                    <p class="small muted">No rival recorded.</p>
                  }
                </rk-section>
              </div>

              <div class="pair">
                <rk-section
                  title="Decision rule"
                  hint="Declared before the results; each outcome names its action."
                >
                  @if (doc.rule; as rule) {
                    <rk-fact-grid [facts]="ruleFacts()" [columns]="2" />
                    @if (rule.outcomes?.length) {
                      <p class="k">Outcome → action</p>
                      <div
                        class="rk-table-wrap"
                        tabindex="0"
                        role="region"
                        aria-label="Outcome to action"
                      >
                        <table class="rk-table" data-testid="ri-dd-outcomes">
                          <caption class="sr-only"> What each outcome does </caption>
                          <thead>
                            <tr>
                              <th scope="col">If</th>
                              <th scope="col">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            @for (o of rule.outcomes!; track $index) {
                              <tr>
                                <td class="rk-wrap">{{ o.if }}</td>
                                <td class="rk-wrap">{{ o.action }}</td>
                              </tr>
                            }
                          </tbody>
                        </table>
                      </div>
                    }
                  } @else {
                    <p class="small muted">No decision rule in the document.</p>
                  }
                </rk-section>
                <rk-section
                  title="Feasibility"
                  hint="The Designer's feasibility answers, one per key."
                >
                  @if (feasibility().length) {
                    <rk-fact-grid [facts]="feasibility()" [columns]="2" />
                  } @else {
                    <p class="small muted">No feasibility answer recorded.</p>
                  }
                </rk-section>
              </div>
            </div>
          } @else {
            <rk-state
              status="empty"
              [compact]="true"
              title="The design document could not be read"
              message="The engine sent no readable ri-design/1 document for this record."
            />
          }
        </div>

        <ng-container rkRail>
          <app-ri-rail
            [related]="links()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-dd"
          />
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class RiDesignDetailPageComponent implements OnInit {
  private readonly api = inject(RiDesignApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchDesign>>(IDLE);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly doc = computed(() => designDocument(this.state().data));
  readonly checks = computed(() => designChecks(this.state().data));
  readonly sortedChecks = computed(() =>
    [...this.checks()].sort((a, b) => Number(a.passed) - Number(b.passed)),
  );
  readonly passedChecks = computed(() => this.checks().filter((c) => c.passed).length);
  readonly failedChecks = computed(() => this.checks().length - this.passedChecks());

  readonly statusState = computed<RkState>(() =>
    riState('design', this.state().data?.summary.status ?? null),
  );

  readonly precedentState = computed<RkState>(() => {
    const d = this.state().data;
    if (!d) return { tone: 'neutral', label: 'Precedent: none' };
    if (d.precedentHidden)
      return {
        tone: 'hidden',
        label: 'Precedent hidden from you',
        hint: 'The precedent is sealed or private to you.',
      };
    if (d.summary.precedentKey)
      return { tone: 'info', label: `Precedent: ${d.summary.precedentKey}` };
    return {
      tone: 'neutral',
      label: 'No precedent',
      hint: this.doc()?.precedent?.noPrecedentReason ?? undefined,
    };
  });

  readonly eyebrow = computed(() => {
    const d = this.state().data;
    if (!d) return '';
    const scope = [d.symbol, d.timeframe].filter(Boolean).join(' ');
    return [`Design record #${d.summary.id}`, scope || null, d.summary.key]
      .filter(Boolean)
      .join(' · ');
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const s = d.summary;
    return riTrail(
      [
        crumb('programme', s.programmeId),
        crumb('question', s.questionId),
        crumb('investigation', s.investigationId),
      ],
      { kind: 'design', label: `#${s.id}` },
    );
  });

  readonly facts = computed<RkFact[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const s = d.summary;
    const doc = this.doc();
    const window =
      d.windowFromUtc || d.windowToUtc
        ? `${utcStamp(d.windowFromUtc, false)} – ${utcStamp(d.windowToUtc, false)} (UTC)`
        : null;
    return [
      { label: 'Decision', value: d.decision, wide: true },
      { label: 'Current default', value: d.currentDefault },
      {
        label: 'Smallest material difference',
        value: d.smallestMaterialDifference,
        empty: 'not stated',
      },
      {
        label: 'Precedent',
        value: d.precedentHidden
          ? 'Hidden: the precedent is sealed or private to you.'
          : (s.precedentKey ?? doc?.precedent?.noPrecedentReason ?? null),
        aside:
          !d.precedentHidden && d.precedentDescriptorId
            ? `descriptor #${d.precedentDescriptorId}`
            : undefined,
        route:
          !d.precedentHidden && d.precedentDescriptorId
            ? [INTEL, 'descriptors', d.precedentDescriptorId]
            : undefined,
        empty: 'none',
        testId: 'ri-dd-precedent',
      },
      {
        label: 'Scope',
        value: [d.symbol ?? 'any symbol', d.timeframe].filter(Boolean).join(' '),
        aside: window ?? undefined,
      },
      {
        label: 'Study',
        value: d.studyId ? `#${d.studyId}` : null,
        route: d.studyId ? ['/research-studio', d.studyId] : undefined,
        empty: 'none',
      },
      { label: 'Frozen', value: utcStamp(s.createdAtUtc), aside: `by ${s.createdBy}` },
      { label: 'Design hash', value: shortSha(s.designHash), mono: true, hint: s.designHash },
      {
        label: 'Amends',
        value: d.amendsDesignRecordId ? `design #${d.amendsDesignRecordId}` : null,
        route: d.amendsDesignRecordId ? [INTEL, 'designs', d.amendsDesignRecordId] : undefined,
        empty: 'none — an original design',
      },
      {
        label: 'Registration',
        value: s.registrationId ? `#${s.registrationId}` : null,
        empty: 'none',
      },
      {
        label: 'Deliverable',
        value: d.deliverableId ? `#${d.deliverableId}` : null,
        aside: d.deliverableId ? 'on the investigation' : undefined,
        empty: 'none',
      },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const s = d.summary;
    return [
      {
        label: 'Compute estimate',
        value: duration(d.computeSecondsEstimate),
        caption: `${num(d.computeSecondsEstimate)} s, the Designer's estimate`,
      },
      { label: 'LLM tokens', value: num(d.tokensEstimate), unit: 'tokens', caption: 'estimate' },
      {
        label: 'Exposure buckets',
        value: d.exposureBucketsEstimate,
        unit: d.exposureBucketsEstimate === 1 ? 'bucket' : 'buckets',
        caption: 'history it would spend (estimate)',
      },
      { label: 'Rivals', value: s.rivalCount, caption: 'competing explanations' },
      {
        label: 'Distinct actions',
        value: s.distinctActions,
        caption: 'outcomes that change the action',
      },
      { label: 'Executed actions', value: s.executedActions, caption: 'so far' },
    ];
  });

  readonly mechanismFacts = computed<RkFact[]>(() => {
    const doc = this.doc();
    return [
      { label: 'Mechanism', value: doc?.mechanism, wide: true, empty: 'not stated' },
      {
        label: 'Discriminating observation',
        value: doc?.discriminating?.observation,
        wide: true,
        empty: 'not stated',
      },
      {
        label: 'Mechanism predicts',
        value: doc?.discriminating?.mechanismPrediction,
        wide: true,
        empty: 'not stated',
      },
      {
        label: 'Falsified by',
        value: doc?.discriminating?.falsifier,
        wide: true,
        empty: 'not stated',
      },
      { label: 'Cheaper first', value: doc?.cost?.cheaperFirst, wide: true, empty: 'not stated' },
    ];
  });

  readonly ruleFacts = computed<RkFact[]>(() => {
    const r = this.doc()?.rule;
    return [
      { label: 'Primary comparison', value: r?.primaryComparison, empty: 'not stated' },
      { label: 'Useful effect', value: r?.usefulEffect, empty: 'not stated' },
      { label: 'Uncertainty', value: r?.uncertaintyMethod, empty: 'not stated' },
      { label: 'Search allowance', value: r?.searchAllowance, empty: 'not stated' },
      { label: 'Stopping rule', value: r?.stoppingRule, empty: 'not stated', wide: true },
    ];
  });

  readonly feasibility = computed<RkFact[]>(() =>
    objectRows(this.doc()?.feasibility).map((f) => ({ label: f.key, value: f.value })),
  );

  readonly links = computed<RiRelated[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const s = d.summary;
    return relatedRows([
      related('investigation', s.investigationId),
      related('question', s.questionId),
      related('programme', s.programmeId),
      related('mandate', d.mandateId, 'funds it'),
      related('run', d.agentRunId, 'Designer'),
      related('descriptor', d.descriptorId, 'this design'),
      d.precedentHidden
        ? { kind: 'Precedent', label: '', withheld: true }
        : related('descriptor', d.precedentDescriptorId, 'precedent'),
      related('study', d.studyId),
      related('design', d.amendsDesignRecordId, 'amended by this one'),
      related('registration', s.registrationId),
      s.investigationId
        ? {
            kind: 'Critic passes',
            label: `for investigation #${s.investigationId}`,
            route: [INTEL, 'design'],
            query: { investigationId: s.investigationId },
          }
        : null,
    ]);
  });

  readonly hints = computed<RiHint[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const s = d.summary;
    const out: RiHint[] = [];
    const failed = this.failedChecks();
    if (failed > 0)
      out.push({ tone: 'bad', text: `${failed} of ${this.checks().length} design checks failed.` });
    if (!s.feasible) out.push({ tone: 'bad', text: 'The Designer judged this trial infeasible.' });
    if (s.waitingFor) out.push({ tone: 'warn', text: `Waiting for ${s.waitingFor}.` });
    if (s.distinctActions < 2)
      out.push({
        tone: 'warn',
        text: 'Fewer than two outcomes lead to different actions — the trial may not change the decision.',
      });
    if (!out.length)
      out.push({
        tone: 'info',
        text: `${this.statusState().label}: ${s.executedActions} action(s) executed so far. The loop runs it on its own.`,
      });
    return out.slice(0, 3);
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const s = d.summary;
    return [
      { key: 'record', label: `#${s.id}`, mono: true },
      { key: 'hash', label: shortSha(s.designHash), mono: true },
      { key: 'by', label: s.createdBy },
      { key: 'updated', label: utcStamp(s.updatedAtUtc) },
    ];
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes('design').subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such design id.' });
      return;
    }
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.refreshError.set(null);
    this.api.design(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The design could not be read.');
        if (quiet && s.status !== 'ready' && this.state().data) {
          this.refreshError.set(s.message ?? 'The design could not be read.');
          return;
        }
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        this.loading.set(false);
        if (quiet && this.state().data) {
          this.refreshError.set(failureState(e, 'The design could not be read.').message);
          return;
        }
        this.state.set(failureState(e, 'The design could not be read.'));
      },
    });
  }
}
