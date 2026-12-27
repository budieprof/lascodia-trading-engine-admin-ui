import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink, RouterOutlet } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTabNavComponent,
  duration,
  num,
  shortSha,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkTab,
} from '@shared/components/research-kit';

import {
  STAGE_LABELS,
  STAGE_PATH,
  STARTING_POINT_LABELS,
  campaignState,
  confirmationNeedsCapture,
  notFullySearched,
  outcomeState,
  remaining,
  stageIndex,
  insufficientEvidenceOf,
  stopReason,
} from '../../model/sd-logic';
import { SdActivityService } from '../../services/sd-activity.service';
import { SdCampaignContext } from '../../services/sd-campaign-context';
import { SdContextService } from '../../services/sd-context.service';

/**
 * One campaign (`/research-studio/campaigns/:id`, `GET campaigns/{id}`, plan §5.6 / §5.19): a VIEW over the RI question,
 * its design record, mandate and stop, plus the design space, search state and stage. The header leads with where it
 * is and what remains; the tabs follow the vision's order — Brief, Search, Families, Result, Forecast.
 */
@Component({
  selector: 'app-sd-campaign',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RouterOutlet,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RkTabNavComponent,
  ],
  providers: [SdCampaignContext],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  template: `
    @if (c.state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="6" label="Loading the campaign…" />
        <rk-skeleton shape="facts" [count]="6" />
      </div>
    } @else if (!c.view()) {
      <div class="panel__head">
        <h2>Campaign #{{ c.id() }}</h2>
        <app-refresh-button [refreshing]="false" (refresh)="c.load()" />
      </div>
      <rk-state
        [panel]="c.state()"
        emptyText="The engine returned nothing for this campaign."
        (retry)="c.load()"
      />
    }

    @if (c.view(); as v) {
      <rk-page-shell
        [eyebrow]="
          'Campaign #' +
          v.campaignId +
          ' · ' +
          spLabel(v.startingPoint) +
          ' · ' +
          v.space.space.symbol +
          ' ' +
          v.space.space.chartTimeframe
        "
        [title]="v.question.title"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Campaign at a glance"
        [asOf]="c.readAt()"
        [source]="
          'strategy-discovery/campaigns/' +
          v.campaignId +
          (v.updatedAtUtc
            ? ' · updated ' + v.updatedAtUtc.replace('T', ' ').slice(0, 16) + ' UTC'
            : '')
        "
        [rail]="true"
        railLabel="Related records and what this means"
        testId="sd-campaign"
      >
        <ng-container rkStatus>
          <span data-testid="sd-campaign-status"><rk-chip [state]="statusState()" /></span>
          <span data-testid="sd-campaign-outcome"><rk-chip [state]="outcome()" /></span>
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="false" (refresh)="refresh()" />
        </ng-container>
        <p rkLede class="lede">
          It decides <strong>{{ v.question.decision }}</strong>. Inside mandate #{{
            v.budget.mandateId
          }}
          it moves between stages with no human click; stopping is always allowed, restarting
          rechecks authority and budget.
        </p>

        <ng-container rkNotice>
          @if (stop(); as s) {
            <div class="notice notice--warn" role="status" data-testid="sd-campaign-stop">
              <span
                ><strong>{{ s.title }}.</strong> {{ s.reason }}</span
              >
            </div>
          }
          @if (evidence(); as ev) {
            <div class="notice notice--info" role="status" data-testid="sd-campaign-insufficient">
              <div>
                <strong>Insufficient evidence — never a pass.</strong> The evidence was too thin to
                judge, so nothing was admitted.
                @if (ev.missing.length) {
                  Missing evidence:
                  <ul class="list" data-testid="sd-campaign-missing">
                    @for (m of ev.missing; track $index) {
                      <li>{{ m }}</li>
                    }
                  </ul>
                } @else {
                  {{ v.outcomeReason ?? 'The engine named no missing evidence.' }}
                }
              </div>
            </div>
          }
          @if (notSearched(); as n) {
            <div class="notice notice--bad" role="status" data-testid="sd-campaign-not-searched">
              <div>
                <strong>Not fully searched.</strong> {{ n.text }}
                @if (n.reason) {
                  <p>The engine’s reason: {{ n.reason }}</p>
                }
              </div>
            </div>
          } @else if (v.status === 'Interrupted') {
            <div class="notice notice--bad" role="status" data-testid="sd-campaign-interrupted">
              <span
                >Interrupted by a technical outage — this is not a scientific result. Resuming
                continues from the last checkpoint.</span
              >
            </div>
          }
          @if (captureBlocks()) {
            <div class="notice notice--warn" role="status" data-testid="sd-campaign-capture">
              <span
                ><strong>Confirmation needs exposure capture.</strong> Exposure capture is off
                (<code>ResearchIntelligenceExposureOptions:CaptureEnabled</code>), so Confirm once
                will refuse: no unspent history may be spent unledgered. The search, challenge and
                selection still run.</span
              >
            </div>
          }
        </ng-container>

        <rk-section title="Where it is" [hint]="stageHint()" testId="sd-campaign-stages">
          <ol class="stepper" aria-label="Campaign stages">
            @for (st of path; track st; let k = $index) {
              <li
                class="step"
                [class.done]="k < idx()"
                [class.current]="k === idx()"
                [attr.aria-current]="k === idx() ? 'step' : null"
              >
                {{ stageLabel(st) }}
              </li>
            }
          </ol>
          @if (v.progress.nextTest) {
            <p class="side" data-testid="sd-campaign-next">
              Next test: <strong>{{ v.progress.nextTest }}</strong>
            </p>
          }
        </rk-section>

        <rk-tab-nav label="Campaign" [tabs]="tabs()" testIdPrefix="sd-ctab-" />
        <router-outlet />

        <ng-container rkRail>
          <rk-section title="Related records" [level]="3">
            <ul class="list" data-testid="sd-campaign-related">
              <li>
                <a [routerLink]="['/research-studio/intelligence/questions', v.question.questionId]"
                  >Question #{{ v.question.questionId }}</a
                >
              </li>
              <li>
                <a [routerLink]="['/research-studio/intelligence/designs', v.design.designRecordId]"
                  >Design record #{{ v.design.designRecordId }}</a
                >
              </li>
              <li>
                <a [routerLink]="['/research-studio/intelligence/mandates', v.budget.mandateId]"
                  >Mandate #{{ v.budget.mandateId }}</a
                >
              </li>
              @if (v.programmeId) {
                <li>
                  <a [routerLink]="['/research-studio/intelligence/programmes', v.programmeId]"
                    >Programme #{{ v.programmeId }}</a
                  >
                </li>
              }
              @if (v.parentStrategyId ?? v.space.space.parentStrategyId; as p) {
                <li>
                  <a [routerLink]="['/strategies', p]">Parent strategy #{{ p }}</a>
                </li>
              }
              @if (v.space.space.parentDesignId; as d) {
                <li>
                  <a [routerLink]="['/research-studio/builder', d]">Parent design #{{ d }}</a>
                </li>
              }
              @if (v.forkedFromCampaignId; as f) {
                <li>
                  <a [routerLink]="['/research-studio/campaigns', f]"
                    >Forked from campaign #{{ f }}</a
                  >
                </li>
              }
              @if (v.handedOffStrategyId; as s) {
                <li>
                  <a [routerLink]="['/strategies', s]">Handed-off strategy #{{ s }}</a>
                </li>
              }
              @if (v.lineageRootStrategyId; as s) {
                <li>
                  <a [routerLink]="['/strategies', s]">Lineage root strategy #{{ s }}</a>
                </li>
              }
              @if (v.portfolioCommissionId; as pc) {
                <li>
                  <a [routerLink]="['/portfolio-intelligence/commissions', pc]"
                    >Portfolio commission #{{ pc }}</a
                  >
                </li>
              }
            </ul>
          </rk-section>
          <rk-section title="What this means" [level]="3">
            <ul class="hints" data-testid="sd-campaign-hints">
              @for (h of hints(); track h) {
                <li>{{ h }}</li>
              }
            </ul>
          </rk-section>
          <rk-section title="Provenance" [level]="3">
            <div class="chips">
              <rk-chip
                kind="fact"
                [label]="'space ' + sha(v.space.hash)"
                [mono]="true"
                size="sm"
                [hint]="'sd-space/1 hash ' + v.space.hash"
              />
              <rk-chip
                kind="fact"
                [label]="'rule ' + sha(v.selection.hash)"
                [mono]="true"
                size="sm"
                [hint]="'sd-select/1 hash ' + v.selection.hash"
              />
              <rk-chip
                kind="fact"
                [label]="'design ' + sha(v.design.hash)"
                [mono]="true"
                size="sm"
                [hint]="'ri-design/1 hash ' + v.design.hash"
              />
              <rk-chip
                kind="fact"
                [label]="v.space.space.seedAlgorithm"
                size="sm"
                [hint]="'seed root ' + v.space.space.seedRoot"
              />
            </div>
          </rk-section>
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class SdCampaignPageComponent implements OnInit {
  readonly c = inject(SdCampaignContext);
  private readonly ctx = inject(SdContextService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(SdActivityService);
  private readonly destroyRef = inject(DestroyRef);
  readonly path = STAGE_PATH;
  readonly now = signal(Date.now());

  readonly tabs = computed<RkTab[]>(() => {
    const base = ['/research-studio/campaigns', String(this.c.id())].join('/');
    return [
      { path: base, label: 'Brief', exact: true, testId: 'sd-ctab-brief' },
      { path: `${base}/search`, label: 'Search', testId: 'sd-ctab-search' },
      { path: `${base}/families`, label: 'Families', testId: 'sd-ctab-families' },
      { path: `${base}/result`, label: 'Result', testId: 'sd-ctab-result' },
      { path: `${base}/forecast`, label: 'Forecast', testId: 'sd-ctab-forecast' },
    ];
  });

  readonly idx = computed(() => stageIndex(this.c.view()?.stage ?? ''));
  readonly statusState = computed(() => campaignState(this.c.view()?.status ?? ''));
  readonly outcome = computed(() => outcomeState(this.c.view()?.outcome ?? ''));
  readonly notSearched = computed(() => {
    const v = this.c.view();
    return v ? notFullySearched(v) : null;
  });
  readonly stop = computed(() => (this.c.view() ? stopReason(this.c.view()!) : null));
  /** sd-evidence/1: the missing evidence the engine named (null for any other outcome). */
  readonly evidence = computed(() => {
    const v = this.c.view();
    return v ? insufficientEvidenceOf(v.outcome, v.outcomeReason) : null;
  });
  readonly rem = computed(() => (this.c.view() ? remaining(this.c.view()!, this.now()) : null));

  /** The "confirmation needs exposure capture" state: capture off and the campaign not past Confirm once. */
  readonly captureBlocks = computed(() => {
    const v = this.c.view();
    if (!v || confirmationNeedsCapture(this.ctx.settings()) !== true) return false;
    const i = stageIndex(v.stage);
    return (
      i >= 0 &&
      i <= stageIndex('Confirming') &&
      !['Cancelled', 'Completed', 'Stopped'].includes(v.status)
    );
  });

  readonly stageHint = computed(() => {
    const v = this.c.view();
    if (!v) return '';
    return this.idx() < 0
      ? `Now ${STAGE_LABELS[v.stage] ?? v.stage} — the campaign is closed.`
      : `Stage ${this.idx() + 1} of ${STAGE_PATH.length}: ${STAGE_LABELS[v.stage] ?? v.stage}.`;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const v = this.c.view();
    if (!v) return [];
    const t: RkCrumb[] = [];
    if (v.programmeId)
      t.push({
        kind: 'Programme',
        label: `#${v.programmeId}`,
        route: ['/research-studio/intelligence/programmes', v.programmeId],
      });
    t.push({
      kind: 'Question',
      label: `#${v.question.questionId}`,
      route: ['/research-studio/intelligence/questions', v.question.questionId],
    });
    t.push({
      kind: 'Mandate',
      label: `#${v.budget.mandateId}`,
      route: ['/research-studio/intelligence/mandates', v.budget.mandateId],
    });
    if (v.forkedFromCampaignId)
      t.push({
        kind: 'Forked from',
        label: `campaign #${v.forkedFromCampaignId}`,
        route: ['/research-studio/campaigns', v.forkedFromCampaignId],
      });
    t.push({ kind: 'Campaign', label: `#${v.campaignId}` });
    return t;
  });

  readonly facts = computed<RkFact[]>(() => {
    const v = this.c.view();
    if (!v) return [];
    const s = v.space.space;
    return [
      {
        label: 'Market',
        value: `${s.symbol} · ${s.chartTimeframe}`,
        aside: s.extraTimeframes.length ? `+ ${s.extraTimeframes.join(', ')} context` : undefined,
      },
      { label: 'Side', value: s.side },
      { label: 'Stage', value: STAGE_LABELS[v.stage] ?? v.stage },
      {
        label: 'Methods',
        value: s.methods.length,
        unit: 'methods',
        aside: s.methods.includes('AiAssisted') ? 'AI-assisted with its AI-off arm' : undefined,
      },
      {
        label: 'Folds',
        value: `${s.folds.count} · ${s.folds.scheme}`,
        aside: `embargo ${s.folds.embargoPct} %`,
      },
      { label: 'Template', value: s.templateKey, empty: 'none (open design)' },
      { label: 'Question family', value: v.question.familyKey, mono: true, empty: 'not sent' },
      {
        label: 'Commissioned (UTC)',
        value: v.createdAtUtc ? v.createdAtUtc.replace('T', ' ').slice(0, 16) : null,
      },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const v = this.c.view();
    const r = this.rem();
    if (!v || !r) return [];
    const p = v.progress;
    return [
      {
        label: 'Attempts',
        value: p.attempts,
        caption: `of ${r.attemptsCap} allowed · every one counted`,
        testId: 'sd-kpi-attempts',
      },
      {
        label: 'Rejected',
        value: p.rejected,
        caption: `of ${p.attempts} attempted · kept and searchable`,
      },
      {
        label: 'Families',
        value: p.families,
        caption: `of ${v.space.space.caps.maxFamilies} allowed (behavioural)`,
      },
      {
        label: 'Compute used',
        value: num(p.computeSeconds / 3600, 2),
        unit: 'h',
        caption: `of ${num(r.computeCapSeconds / 3600, 1)} h campaign cap`,
        tone: r.binding === 'compute' ? 'warn' : undefined,
      },
      {
        label: 'Time left',
        value: r.hoursLeft === null ? null : num(r.hoursLeft, 1),
        unit: 'h',
        caption:
          r.hoursLeft === null
            ? 'start time not sent — unknown'
            : `of ${r.hoursCap} h elapsed-time cap`,
        tone: r.binding === 'time' ? 'warn' : undefined,
        testId: 'sd-kpi-time',
      },
      {
        label: 'Mandate trials left',
        value: v.budget.trialsRemaining,
        caption: `${duration(v.budget.computeSecondsRemaining)} compute left in the mandate`,
      },
    ];
  });

  readonly hints = computed(() => {
    const v = this.c.view();
    const r = this.rem();
    if (!v || !r) return [];
    const h: string[] = [];
    if (this.captureBlocks())
      h.push(
        'Confirm once will be refused until exposure capture is on; the rest of the campaign is unaffected.',
      );
    if (r.binding && v.status === 'Active')
      h.push(
        r.binding === 'time'
          ? 'The elapsed-time cap is the nearest limit: the search stops there whatever else remains.'
          : r.binding === 'compute'
            ? 'The compute cap is the nearest limit on this campaign.'
            : 'The attempt cap is the nearest limit on this campaign.',
      );
    if (v.progress.attempts > 0)
      h.push(
        `${v.progress.rejected} of ${v.progress.attempts} attempts were rejected; they count as trials and stay searchable on the Search tab.`,
      );
    if (v.reopenObservation) h.push(`Reopens on: ${v.reopenObservation}`);
    return h.slice(0, 3);
  });

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    this.c.id.set(Number.isSafeInteger(id) && id > 0 ? id : 0);
    this.c.load();
    const t = setInterval(() => this.now.set(Date.now()), 60_000);
    const sub = this.activity.changes('campaign').subscribe((e) => {
      if (e.cause !== 'push' || !e.subjectId || e.subjectId === this.c.id()) this.c.load();
      if (e.views.includes('result') && this.c.report()) this.c.loadReport(true);
    });
    this.destroyRef.onDestroy(() => {
      clearInterval(t);
      sub.unsubscribe();
    });
  }

  refresh(): void {
    this.c.load();
    if (this.c.report()) this.c.loadReport(true);
  }

  spLabel(s: string): string {
    return STARTING_POINT_LABELS[s] ?? s;
  }
  stageLabel(s: string): string {
    return STAGE_LABELS[s] ?? s;
  }
  sha(s: string): string {
    return shortSha(s);
  }
}
