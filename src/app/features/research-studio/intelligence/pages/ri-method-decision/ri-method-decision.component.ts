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
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num as kitNum,
  shortSha,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';

import {
  RiDocFactsComponent,
  RiRailComponent,
  RiStaleComponent,
  type RiHint,
  type RiProvenance,
} from '../../components/ri-kit';
import {
  INTEL,
  crumb,
  related,
  relatedRows,
  riRef,
  riTrail,
  type RiRelated,
} from '../../model/ri-links';
import { FORECAST_LABEL, followUpSplit, num, pct, scoreText, words } from '../../model/ri-method';
import { riState } from '../../model/ri-states';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import type { ResearchMethodDecisionDetail } from '../../types/ri-method.types';

/** One ranked alternative as a table row: its known columns, the rest kept verbatim. */
interface AltRow {
  i: number;
  cells: Record<string, string>;
  investigationId: number | null;
}

function altRows(v: unknown): { columns: string[]; rows: AltRow[]; raw: boolean } {
  if (!Array.isArray(v)) return { columns: [], rows: [], raw: v != null };
  const cols: string[] = [];
  const rows: AltRow[] = v.map((x, i) => {
    const cells: Record<string, string> = {};
    let investigationId: number | null = null;
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      for (const [k, val] of Object.entries(x as Record<string, unknown>)) {
        if (!cols.includes(k)) cols.push(k);
        cells[k] =
          val === null || val === undefined
            ? '—'
            : typeof val === 'object'
              ? JSON.stringify(val)
              : String(val);
        if (k === 'investigationId' && typeof val === 'number') investigationId = val;
      }
    } else {
      if (!cols.includes('value')) cols.push('value');
      cells['value'] = typeof x === 'string' ? x : JSON.stringify(x);
    }
    return { i: i + 1, cells, investigationId };
  });
  return { columns: cols, rows, raw: false };
}

/**
 * One recorded decision (`GET method-learning/decisions/{id}`, intel.read; a hidden one reads `-14` — "hidden from you or
 * does not exist"): leads with what was decided and its three forecasts, then the policy, selection and setting as facts;
 * each forecast's score against its base rate (Missing and Ineligible named with their reason — never 0) with its timing;
 * the follow-ups (linked evidence) with their Missing reasons apart and, while open, why the outcome is still pending; the
 * ranked alternatives as a table and the context as facts (verbatim under "As recorded"). Read only.
 */
@Component({
  selector: 'app-ri-method-decision',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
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
      .cell-sub {
        display: block;
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .list {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .list li {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 8px;
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline);
      }
      .list li:first-child {
        border-top: 0;
      }
      .mono {
        font-family: var(--font-mono, monospace);
        font-size: 12px;
      }
      .when {
        margin-left: auto;
        font-size: 12px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .h4 {
        margin: 10px 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .m0 {
        margin: 0;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="5" label="Loading the decision…" />
        <rk-skeleton shape="facts" [count]="8" />
      </div>
    } @else if (!state().data) {
      <rk-page-shell
        [eyebrow]="'Recorded decision #' + id()"
        [title]="'Recorded decision #' + id()"
        [trail]="baseTrail()"
      >
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <rk-state
          [panel]="state()"
          [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
          emptyText="The engine returned nothing for this decision."
          (retry)="load()"
        />
      </rk-page-shell>
    }
    @if (state().data; as x) {
      @let d = x.decision;
      <rk-page-shell
        [eyebrow]="'Recorded decision #' + d.id + ' · ' + d.role + ' · ' + d.policyKey"
        [title]="chip('methodDecision', d.kind).label + ' — ' + d.familyKey"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="The three forecasts"
        [asOf]="readAt()"
        [source]="'recorded ' + stamp(d.recordedAtUtc) + ' · cycle ' + d.cycleKey"
        [rail]="true"
        testId="ri-mdd-summary"
      >
        <ng-container rkStatus>
          <rk-chip [state]="chip('methodDecision', d.kind)" />
          <span data-testid="ri-mdd-digest"
            ><rk-chip
              [tone]="d.digestValid ? 'ok' : 'bad'"
              [label]="'digest ' + (d.digestValid ? 'verifies' : 'does NOT verify')"
          /></span>
          @if (d.arm) {
            <rk-chip tone="info" [label]="'arm ' + d.arm" />
          }
          @if (d.exploration) {
            <rk-chip tone="info" label="exploration" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
        </ng-container>
        <p rkLede class="lede">
          Recorded before the work ran with its three forecasts; follow-ups and scores arrive later.
          Read only — the Director decides on its own.
        </p>
        <ng-container rkNotice>
          @if (x.pendingReason) {
            <p class="notice notice--warn" role="note" data-testid="ri-mdd-pending">
              <span>Pending: {{ x.pendingReason }}</span>
            </p>
          }
        </ng-container>
        <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />

        <rk-section
          title="Scores"
          [count]="x.scores.length"
          countNoun="scores"
          hint="Each forecast against its outcome and the prequential base rate. Missing and Ineligible are named, never 0."
          [flush]="x.scores.length > 0"
        >
          @if (x.scores.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Forecast scores table"
            >
              <table class="rk-table" data-testid="ri-mdd-scores">
                <caption class="sr-only">
                  Each forecast against its outcome and the prequential base rate
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Forecast</th>
                    <th scope="col" class="num">Probability</th>
                    <th scope="col">Outcome</th>
                    <th scope="col">Score</th>
                    <th scope="col" class="num">Base rate</th>
                    <th scope="col" class="num">Base Brier</th>
                    <th scope="col">Outcome known (UTC)</th>
                    <th scope="col">Scored (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (s of x.scores; track s.id) {
                    <tr [attr.data-testid]="'ri-mdd-score-' + s.kind">
                      <th scope="row">{{ label(s.kind) }}</th>
                      <td class="num">{{ pct(s.probability) }}</td>
                      <td>
                        {{ s.outcome === null ? 'unknown' : s.outcome ? 'yes' : 'no' }}
                      </td>
                      <td>
                        <rk-chip [state]="chip('scoreStatus', s.status)" size="sm" />
                        <span class="cell-sub">{{ scoreText(s) }}</span>
                      </td>
                      <td class="num">
                        {{ pct(s.baseRate) }}
                        <span class="cell-sub"
                          >n {{ s.baseRateSample }} · {{ s.baseRateStratum }}</span
                        >
                      </td>
                      <td class="num">{{ num(s.baseRateBrier) }}</td>
                      <td class="num">
                        {{ s.outcomeKnownAtUtc ? stamp(s.outcomeKnownAtUtc) : 'not yet' }}
                      </td>
                      <td class="num">
                        {{ stamp(s.scoredAtUtc) }}
                        <span class="cell-sub">{{ s.ruleVersion }}</span>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <rk-state
              status="empty"
              [compact]="true"
              title="No forecast scored yet"
              message="A forecast is scored once its horizon passes or its outcome is known."
            />
          }
        </rk-section>

        <rk-section
          title="Follow-ups"
          [count]="x.followUps.length"
          countNoun="follow-ups"
          hint="What happened after the decision; Missing ones are kept apart, never counted as 0."
        >
          @if (split().observed.length) {
            <ul class="list" data-testid="ri-mdd-followups">
              @for (f of split().observed; track f.id) {
                <li [attr.data-testid]="'ri-mdd-followup-' + f.id">
                  <rk-chip
                    [tone]="chip('followUp', f.kind).tone"
                    [label]="words(f.kind)"
                    size="sm"
                  />
                  @if (refRoute(f.evidenceRef); as r) {
                    <a class="mono" [routerLink]="r">{{ f.evidenceRef }}</a>
                  } @else {
                    <code>{{ f.evidenceRef }}</code>
                  }
                  <span>{{ f.reason }}</span>
                  @if (f.value !== null) {
                    <span class="cell-sub">value: {{ f.value ? 'yes' : 'no' }}</span>
                  }
                  <span class="when">observed {{ stamp(f.observedAtUtc) }}</span>
                </li>
              }
            </ul>
          } @else {
            <p class="m0 muted">No follow-up observed yet.</p>
          }
          @if (split().missing.length) {
            <div class="h4">Missing</div>
            <ul class="list" data-testid="ri-mdd-missing">
              @for (f of split().missing; track f.id) {
                <li>
                  <rk-chip tone="warn" label="missing" size="sm" />
                  <span>{{ f.reason }}</span>
                  <code>{{ f.evidenceRef }}</code>
                  <span class="when">{{ stamp(f.observedAtUtc) }}</span>
                </li>
              }
            </ul>
          }
        </rk-section>

        <div class="pair">
          <rk-section
            title="Alternatives"
            [count]="alts().rows.length"
            countNoun="alternatives"
            hint="Every alternative and its ranking, as recorded."
            [flush]="alts().rows.length > 0"
          >
            @if (alts().rows.length) {
              <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Alternatives table">
                <table class="rk-table" data-testid="ri-mdd-alternatives">
                  <caption class="sr-only"> Ranked alternatives </caption>
                  <thead>
                    <tr>
                      <th scope="col" class="num">#</th>
                      @for (c of alts().columns; track c) {
                        <th scope="col">{{ spacedKey(c) }}</th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of alts().rows; track a.i) {
                      <tr>
                        <th scope="row" class="num">{{ a.i }}</th>
                        @for (c of alts().columns; track c) {
                          <td>
                            @if (c === 'investigationId' && a.investigationId) {
                              <a [routerLink]="[intel, 'investigations', a.investigationId]"
                                >#{{ a.investigationId }}</a
                              >
                            } @else {
                              {{ a.cells[c] ?? '—' }}
                            }
                          </td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <app-ri-doc-facts
                [doc]="x.alternatives"
                emptyText="No alternative recorded."
                rawLabel="As recorded (alternatives)"
              />
            }
          </rk-section>
          <rk-section title="Context" hint="What the decision was taken in.">
            <app-ri-doc-facts
              [doc]="x.context"
              [columns]="2"
              emptyText="No context recorded."
              rawLabel="As recorded (context)"
            />
          </rk-section>
        </div>

        <ng-container rkRail>
          <app-ri-rail
            [related]="links()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-mdd"
          />
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class RiMethodDecisionPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly words = words;
  readonly pct = pct;
  readonly num = num;
  readonly chip = riState;
  readonly scoreText = scoreText;
  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchMethodDecisionDetail>>(IDLE);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly split = computed(() => followUpSplit(this.state().data?.followUps ?? []));
  readonly alts = computed(() => altRows(this.state().data?.alternatives));

  readonly baseTrail = computed<RkCrumb[]>(() =>
    riTrail(
      [
        { kind: 'Method learning', label: 'Method learning', route: [INTEL, 'method'] },
        { kind: 'Decisions', label: 'Decision population', route: [INTEL, 'method', 'decisions'] },
      ],
      { kind: 'methoddecision', label: `#${this.id()}` },
    ),
  );

  readonly trail = computed<RkCrumb[]>(() => {
    const d = this.state().data?.decision;
    if (!d) return this.baseTrail();
    return riTrail(
      [
        { kind: 'Decisions', label: 'Decision population', route: [INTEL, 'method', 'decisions'] },
        crumb('comparison', d.comparisonId),
        crumb('investigation', d.investigationId),
      ],
      { kind: 'methoddecision', label: `#${d.id}` },
    );
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.state().data?.decision;
    if (!d) return [];
    return [
      {
        label: 'Decision change',
        value: pct(d.predictedChangeProbability),
        caption: 'forecast probability',
        testId: 'ri-mdd-forecasts',
      },
      {
        label: 'Resolution',
        value: pct(d.predictedResolutionProbability),
        caption: 'within the horizon',
      },
      {
        label: 'Durability',
        value: pct(d.predictedDurabilityProbability),
        caption: 'of the answer',
      },
      {
        label: 'Horizon',
        value: d.horizonDays,
        unit: 'days',
        caption: `due ${utcStamp(d.forecastDueAtUtc)}`,
      },
      {
        label: 'Rank',
        value: d.rank === null ? null : `${d.rank} of ${d.candidateCount ?? '—'}`,
        caption: d.score === null ? 'no score' : `score ${num(d.score, 3)}`,
      },
    ];
  });

  readonly facts = computed<RkFact[]>(() => {
    const d = this.state().data?.decision;
    if (!d) return [];
    return [
      {
        label: 'Policy',
        value: d.policyKey,
        mono: true,
        aside: `digest ${shortSha(d.policyDigest)}`,
        hint: d.policyDigest,
      },
      {
        label: 'Arm',
        value: d.arm,
        aside:
          d.assignmentProbability === null
            ? undefined
            : `assignment p ${pct(d.assignmentProbability)}`,
        empty: 'none (not in a comparison)',
      },
      {
        label: 'Selection probability',
        value: pct(d.selectionProbability),
        hint: '1 or 0 for the deterministic ranking — stated, not hidden.',
      },
      { label: 'Family', value: d.familyKey, aside: `partition ${d.partitionKey}`, mono: true },
      { label: 'Market', value: d.market },
      { label: 'Mechanism', value: d.mechanism },
      { label: 'Method', value: d.method, empty: 'none' },
      {
        label: 'Question',
        value: d.questionType,
        aside:
          [
            d.difficulty !== null ? `difficulty ${d.difficulty}` : '',
            d.queue ? `queue ${d.queue}` : '',
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
        empty: 'not recorded',
      },
      {
        label: 'Budget',
        value: `${kitNum(d.budgetComputeSeconds)} s · ${kitNum(d.budgetLlmTokens)} tokens · ${kitNum(d.budgetExposureBuckets)} buckets`,
      },
      {
        label: 'Cycle capacity',
        value: `${kitNum(d.capacityComputeSeconds)} s · ${kitNum(d.capacitySlots)} slots · ${kitNum(d.remainingExposureBuckets)} buckets left`,
      },
      { label: 'Model', value: d.modelVersion, mono: true, empty: 'not recorded' },
      { label: 'Recorded', value: utcStamp(d.recordedAtUtc), aside: d.cycleKey },
    ];
  });

  readonly links = computed<RiRelated[]>(() => {
    const d = this.state().data?.decision;
    if (!d) return [];
    return relatedRows([
      related('investigation', d.investigationId),
      related('question', d.questionId),
      related('comparison', d.comparisonId, d.arm ? `arm ${d.arm}` : undefined),
      { kind: 'Decisions', label: 'Decision population', route: [INTEL, 'method', 'decisions'] },
    ]);
  });

  readonly hints = computed<RiHint[]>(() => {
    const x = this.state().data;
    if (!x) return [];
    const out: RiHint[] = [];
    if (!x.decision.digestValid)
      out.push({
        tone: 'bad',
        text: 'The content digest does not verify: the record changed after it was written.',
      });
    if (this.split().missing.length)
      out.push({
        tone: 'warn',
        text: `${this.split().missing.length} follow-up(s) are missing — kept apart, never scored as 0.`,
      });
    if (x.pendingReason) out.push({ tone: 'info', text: `Still open: ${x.pendingReason}.` });
    return out;
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const d = this.state().data?.decision;
    if (!d) return [];
    return [
      { key: 'record', label: `#${d.id}`, mono: true },
      { key: 'content', label: shortSha(d.contentDigest), mono: true },
      { key: 'recorded', label: utcStamp(d.recordedAtUtc) },
    ];
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes('method').subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  label(kind: string): string {
    return FORECAST_LABEL[kind] ?? words(kind);
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  refRoute(ref: string) {
    return riRef(ref)?.route ?? null;
  }

  spacedKey(k: string): string {
    return k === 'investigationId' ? 'Investigation' : words(k);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such decision id.' });
      return;
    }
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api.decision(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The decision could not be read.');
        if (quiet && this.state().data && s.status !== 'ready') {
          this.refreshError.set(s.message ?? 'The decision could not be read.');
          return;
        }
        this.refreshError.set(null);
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e) => {
        this.loading.set(false);
        const s = failureState<ResearchMethodDecisionDetail>(e, 'The decision could not be read.');
        if (quiet && this.state().data) {
          this.refreshError.set(s.message);
          return;
        }
        this.state.set(s);
      },
    });
  }
}
