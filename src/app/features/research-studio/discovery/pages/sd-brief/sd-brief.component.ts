import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  RkChipComponent,
  RkFactGridComponent,
  RkSectionComponent,
  RkStateComponent,
  duration,
  num,
  utcStamp,
  type RkFact,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { RiDesignApiService } from '@features/research-studio/intelligence/services/ri-design-api.service';
import { RiExposureApiService } from '@features/research-studio/intelligence/services/ri-api.service';
import type {
  DesignDocumentPayload,
  ResearchDesign,
} from '@features/research-studio/intelligence/types/ri-design.types';

import {
  HISTORY_MONTHS,
  KIND_LABELS,
  allowanceView,
  historyBudget,
  methodLabel,
  remaining,
  stopReason,
  type HistoryBudget,
} from '../../model/sd-logic';
import { SdApiService } from '../../services/sd-api.service';
import { SdCampaignContext } from '../../services/sd-campaign-context';
import { SdContextService } from '../../services/sd-context.service';
import type { ComputeAllowance } from '../../types/sd.types';

/**
 * Brief (vision §3.1 "Open the brief"): the question, the nearest prior finding, the market and data cut, the proposed
 * explanation and the competing one, the cheapest decisive test and the remaining allowance. The campaign view carries
 * the question, the registered rules and the space; the explanations, precedent and test come from its frozen design
 * record (RI-9, `intel.read`). A stopped or refused request leads with its reason (in the page header).
 */
@Component({
  selector: 'app-sd-brief',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkChipComponent, RkFactGridComponent, RkSectionComponent, RkStateComponent],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  template: `
    @if (c.view(); as v) {
      @if (stop(); as s) {
        <rk-section title="Stopped with a reason" tone="warn" testId="sd-brief-stop">
          <p class="big">{{ s.title }}</p>
          <p class="m0">{{ s.reason }}</p>
          @if (v.reopenObservation) {
            <p class="side">What would reopen it: {{ v.reopenObservation }}</p>
          }
        </rk-section>
      }

      <div class="pair">
        <rk-section title="The question" testId="sd-brief-question">
          <p class="big">{{ v.question.title }}</p>
          <p class="m0">Decision: {{ v.question.decision }}</p>
          <rk-fact-grid [columns]="2" [facts]="questionFacts()" />
        </rk-section>

        <rk-section title="Nearest prior finding" testId="sd-brief-precedent">
          @if (design().data; as d) {
            @let doc = docOf(d);
            @if (d.precedentHidden) {
              <rk-chip tone="hidden" label="The precedent is hidden from you or does not exist" />
            } @else if (doc.precedent?.key || d.precedentDescriptorId) {
              <p class="m0">
                <code>{{ doc.precedent?.key ?? 'precedent' }}</code>
                @if (d.precedentDescriptorId) {
                  —
                  <a
                    [routerLink]="[
                      '/research-studio/intelligence/descriptors',
                      d.precedentDescriptorId,
                    ]"
                    >descriptor #{{ d.precedentDescriptorId }}</a
                  >
                }
              </p>
              @if (
                d.smallestMaterialDifference ?? doc.precedent?.smallestMaterialDifference;
                as diff
              ) {
                <p class="side">What is materially different this time: {{ diff }}</p>
              }
            } @else {
              <p class="m0">No relevant precedent.</p>
              @if (doc.precedent?.noPrecedentReason) {
                <p class="side">{{ doc.precedent?.noPrecedentReason }}</p>
              }
            }
          } @else {
            @if (!ctx.canIntel()) {
              <rk-state
                status="noPermission"
                permission="intel.read"
                why="the precedent is part of the design record"
                [compact]="true"
              />
            } @else {
              <rk-state [panel]="design()" [compact]="true" (retry)="loadDesign()" />
            }
          }
        </rk-section>
      </div>

      <div class="pair">
        <rk-section title="Market and data cut" testId="sd-brief-data">
          <rk-fact-grid [columns]="2" [facts]="dataFacts()" />
        </rk-section>

        <rk-section title="The explanation and the competing one" testId="sd-brief-explanations">
          @if (design().data; as d) {
            @let doc = docOf(d);
            <p class="lbl">Proposed explanation</p>
            <p class="m0" data-testid="sd-brief-mechanism">{{ doc.mechanism ?? 'not declared' }}</p>
            <p class="lbl" style="margin-top: 8px">Competing explanations</p>
            <ul class="list" data-testid="sd-brief-rivals">
              @for (r of doc.rivals ?? []; track $index) {
                <li>
                  {{ r.explanation ?? 'not stated' }}
                  @if (r.predictionIfMechanismAbsent) {
                    <div class="cell-sub">
                      If the proposed explanation is wrong: {{ r.predictionIfMechanismAbsent }}
                    </div>
                  }
                </li>
              } @empty {
                <li class="muted">No competing explanation was registered.</li>
              }
            </ul>
          } @else if (!ctx.canIntel()) {
            <rk-state
              status="noPermission"
              permission="intel.read"
              why="the explanations live in the design record"
              [compact]="true"
            />
          } @else {
            <rk-state [panel]="design()" [compact]="true" (retry)="loadDesign()" />
          }
        </rk-section>
      </div>

      <div class="pair">
        <rk-section title="Cheapest decisive test" testId="sd-brief-test">
          @if (design().data; as d) {
            @let doc = docOf(d);
            <p class="m0">{{ doc.discriminating?.observation ?? 'not declared' }}</p>
            @if (doc.discriminating?.falsifier) {
              <p class="side">Falsified by: {{ doc.discriminating?.falsifier }}</p>
            }
            @if (doc.discriminating?.mechanismPrediction) {
              <p class="side">
                The explanation predicts: {{ doc.discriminating?.mechanismPrediction }}
              </p>
            }
            @if (doc.cost?.cheaperFirst) {
              <p class="side">Cheaper first: {{ doc.cost?.cheaperFirst }}</p>
            }
            <p class="side">
              Design estimate: {{ dur(d.computeSecondsEstimate) }} compute ·
              {{ n(d.tokensEstimate, 0) }} tokens · {{ d.exposureBucketsEstimate }} exposure buckets
            </p>
          } @else if (!ctx.canIntel()) {
            <rk-state
              status="noPermission"
              permission="intel.read"
              why="the test is part of the design record"
              [compact]="true"
            />
          } @else {
            <rk-state [panel]="design()" [compact]="true" (retry)="loadDesign()" />
          }
          @if (v.progress.nextTest) {
            <p class="side" data-testid="sd-brief-next">
              The runner's next test: <strong>{{ v.progress.nextTest }}</strong>
            </p>
          }
        </rk-section>

        <rk-section title="Remaining allowance" testId="sd-brief-allowance">
          <rk-fact-grid [columns]="2" [facts]="allowanceFacts()" />
          @if (history(); as h) {
            @if (h.data; as b) {
              <p class="side" data-testid="sd-brief-history">
                History on {{ b.symbol }}{{ b.timeframe ? ' ' + b.timeframe : '' }}:
                {{ b.unspent }} of {{ b.months }} months unspent ({{ b.untouched }} untouched),
                spent at {{ n(b.ratePer30Days, 2) }} months per 30 days
                {{ b.runwayDays === null ? '' : '· runway ' + b.runwayDays + ' days' }}.
                {{
                  b.confirmationAllowed
                    ? 'A confirmation is allowed.'
                    : 'A confirmation is refused: ' + (b.refusal ?? 'no unspent window')
                }}
              </p>
            } @else if (!ctx.canIntel()) {
              <rk-state
                status="noPermission"
                permission="intel.read"
                why="the history budget is read from the exposure ledger"
                [compact]="true"
              />
            } @else if (h.status !== 'loading') {
              <rk-state [panel]="h" [compact]="true" (retry)="loadHistory()" />
            }
          }
        </rk-section>
      </div>

      <rk-section
        title="Registered before the first attempt"
        hint="Frozen and hashed at commission. Changing any of them means forking the campaign."
        testId="sd-brief-rules"
      >
        <div class="pair">
          <div>
            <p class="lbl">Primary comparison</p>
            <p class="m0">{{ v.design.primaryComparison || 'not declared' }}</p>
            <p class="lbl" style="margin-top: 8px">Minimum useful effect</p>
            <p class="m0">{{ v.design.usefulEffect || 'not declared' }}</p>
            <p class="lbl" style="margin-top: 8px">Search allowance</p>
            <p class="m0">{{ v.design.searchAllowance || 'not declared' }}</p>
            <p class="lbl" style="margin-top: 8px">Stopping rule</p>
            <p class="m0">{{ v.design.stoppingRule || 'not declared' }}</p>
          </div>
          <div>
            <p class="lbl">Allowed design space</p>
            <ul class="list" data-testid="sd-brief-space">
              @for (row of allowedRows(); track row.kind) {
                <li>
                  <strong>{{ row.label }}</strong
                  >: {{ row.keys.length ? row.keys.join(', ') : 'any block the catalogue allows' }}
                </li>
              } @empty {
                <li class="muted">No slot restricted beyond the catalogue.</li>
              }
              @for (l of v.space.space.locks.locks; track $index) {
                <li>
                  <rk-chip
                    [tone]="l.kind === 'Semantic' ? 'warn' : 'info'"
                    [label]="
                      (l.kind === 'Semantic' ? 'Pinned (semantic only)' : 'Locked') +
                      ': ' +
                      l.blockId
                    "
                    size="sm"
                  />
                </li>
              }
            </ul>
            <p class="lbl" style="margin-top: 8px">Methods</p>
            <p class="m0">{{ methods() }}</p>
            <p class="lbl" style="margin-top: 8px">Selection rule</p>
            @if (selection(); as sel) {
              <ul class="list" data-testid="sd-brief-selection">
                @for (k of sel.constraints; track $index) {
                  <li>
                    <code>{{ k.key }} {{ k.op }} {{ k.value }}</code>
                  </li>
                }
                <li>Objectives: {{ sel.objectives.join(', ') || 'none' }}</li>
              </ul>
            } @else {
              <p class="m0 muted">The registered rule could not be read as sd-select/1.</p>
            }
          </div>
        </div>
      </rk-section>
    }
  `,
})
export class SdBriefTabComponent implements OnInit {
  readonly c = inject(SdCampaignContext);
  readonly ctx = inject(SdContextService);
  private readonly api = inject(SdApiService);
  private readonly riDesign = inject(RiDesignApiService);
  private readonly ri = inject(RiExposureApiService);

  readonly design = signal<PanelState<ResearchDesign>>(IDLE);
  readonly allowance = signal<PanelState<ComputeAllowance>>(IDLE);
  readonly history = signal<PanelState<HistoryBudget> | null>(null);
  private loadedFor = 0;

  readonly stop = computed(() => (this.c.view() ? stopReason(this.c.view()!) : null));

  readonly questionFacts = computed<RkFact[]>(() => {
    const v = this.c.view();
    if (!v) return [];
    return [
      {
        label: 'Question',
        value: `#${v.question.questionId}`,
        route: ['/research-studio/intelligence/questions', v.question.questionId],
      },
      { label: 'Family', value: v.question.familyKey, mono: true },
      {
        label: 'Design record',
        value: `#${v.design.designRecordId}`,
        route: ['/research-studio/intelligence/designs', v.design.designRecordId],
      },
      { label: 'Starting point', value: v.startingPoint },
    ];
  });

  readonly dataFacts = computed<RkFact[]>(() => {
    const v = this.c.view();
    if (!v) return [];
    const s = v.space.space;
    const d = this.design().data;
    const doc = d ? this.docOf(d) : null;
    const from = d?.windowFromUtc ?? doc?.scope?.fromUtc ?? null;
    const to = d?.windowToUtc ?? doc?.scope?.toUtc ?? null;
    return [
      { label: 'Market', value: s.symbol },
      {
        label: 'Chart timeframe',
        value: s.chartTimeframe,
        aside: s.extraTimeframes.length
          ? `context ${s.extraTimeframes.join(', ')} (completed bars only)`
          : undefined,
      },
      { label: 'Side', value: s.side },
      {
        label: 'Development folds',
        value: s.folds.count,
        unit: 'folds',
        aside: `${s.folds.scheme}, embargo ${s.folds.embargoPct} %`,
      },
      {
        label: 'Data window (UTC)',
        value: from && to ? `${utcStamp(from, false)} → ${utcStamp(to, false)}` : null,
        empty: d ? 'not declared' : 'design record not read',
        wide: true,
      },
      {
        label: 'Data study',
        value: doc?.scope?.studyId ? `#${doc.scope.studyId}` : null,
        route: doc?.scope?.studyId ? ['/research-studio', doc.scope.studyId] : undefined,
        empty: 'none',
      },
    ];
  });

  readonly allowanceFacts = computed<RkFact[]>(() => {
    const v = this.c.view();
    if (!v) return [];
    const r = remaining(v, Date.now());
    const a = this.allowance().data;
    const av = a ? allowanceView(a) : null;
    return [
      { label: 'Mandate trials left', value: v.budget.trialsRemaining, unit: 'trials' },
      { label: 'Mandate compute left', value: duration(v.budget.computeSecondsRemaining) },
      {
        label: 'Mandate LLM tokens left',
        value: num(v.budget.llmTokensRemaining, 0),
        unit: 'tokens',
      },
      {
        label: 'Mandate exposure buckets left',
        value: v.budget.exposureBucketsRemaining,
        unit: 'buckets',
      },
      { label: 'Campaign attempts left', value: r.attemptsLeft, aside: `of ${r.attemptsCap}` },
      {
        label: 'Campaign compute left',
        value: duration(r.computeLeftSeconds),
        aside: `of ${duration(r.computeCapSeconds)}`,
      },
      {
        label: 'Organisation compute today',
        value: av ? duration(av.todayLeftSeconds) : null,
        aside: a ? `left of ${duration(a.dailyLimitSeconds)}` : undefined,
        empty: this.allowance().status === 'loading' ? 'reading…' : 'not read',
      },
      {
        label: 'Organisation compute this month',
        value: av ? duration(av.monthLeftSeconds) : null,
        aside: a ? `left of ${duration(a.monthlyLimitSeconds)}` : undefined,
        empty: this.allowance().status === 'loading' ? 'reading…' : 'not read',
      },
    ];
  });

  readonly allowedRows = computed(() => {
    const v = this.c.view();
    if (!v) return [];
    return Object.entries(v.space.space.allowed ?? {}).map(([kind, keys]) => ({
      kind,
      label: KIND_LABELS[kind] ?? kind,
      keys: keys ?? [],
    }));
  });

  readonly methods = computed(
    () => (this.c.view()?.space.space.methods ?? []).map(methodLabel).join(', ') || 'none',
  );

  readonly selection = computed(() => {
    const v = this.c.view();
    if (!v) return null;
    try {
      const doc = JSON.parse(v.selection.json) as {
        schema?: string;
        constraints?: { key: string; op: string; value: unknown }[];
        objectives?: string[];
      };
      return doc.schema === 'sd-select/1'
        ? { constraints: doc.constraints ?? [], objectives: doc.objectives ?? [] }
        : null;
    } catch {
      return null;
    }
  });

  constructor() {
    // The view arrives through the parent; read the design record and the history once per campaign.
    effect(() => {
      const v = this.c.view();
      if (!v || this.loadedFor === v.campaignId) return;
      untracked(() => {
        this.loadedFor = v.campaignId;
        this.loadDesign();
        this.loadHistory();
      });
    });
  }

  ngOnInit(): void {
    this.loadAllowance();
  }

  docOf(d: ResearchDesign): DesignDocumentPayload {
    return (
      d.document && typeof d.document === 'object' ? d.document : {}
    ) as DesignDocumentPayload;
  }
  dur(s: number): string {
    return duration(s);
  }
  n(v: number, d: number): string {
    return num(v, d);
  }

  loadDesign(): void {
    const v = this.c.view();
    if (!v || !this.ctx.canIntel()) return;
    this.design.set(LOADING);
    this.riDesign.design(v.design.designRecordId).subscribe({
      next: (r) =>
        this.design.set(envelopeState(r, 'The engine refused the design record.', () => false)),
      error: (e) => this.design.set(failureState(e, 'The design record could not be read.')),
    });
  }

  loadAllowance(): void {
    this.allowance.set(LOADING);
    this.api.allowance().subscribe({
      next: (r) =>
        this.allowance.set(envelopeState(r, 'The engine refused the allowance.', () => false)),
      error: (e) => this.allowance.set(failureState(e, 'The allowance could not be read.')),
    });
  }

  loadHistory(): void {
    const v = this.c.view();
    if (!v) return;
    if (!this.ctx.canIntel()) {
      this.history.set({ status: 'forbidden', data: null, message: null });
      return;
    }
    const now = new Date();
    const from = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (HISTORY_MONTHS - 1), 1),
    );
    this.history.set(LOADING);
    this.ri
      .freshness({
        symbol: v.space.space.symbol,
        timeframe: v.space.space.chartTimeframe,
        family: v.question.familyKey,
        from: from.toISOString(),
        to: now.toISOString(),
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The engine refused the freshness read.', () => false);
          this.history.set(
            s.data
              ? { status: 'ready', data: historyBudget(s.data, Date.now()), message: null }
              : { status: s.status, data: null, message: s.message },
          );
        },
        error: (e) => this.history.set(failureState(e)),
      });
  }
}
