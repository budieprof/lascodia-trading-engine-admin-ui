import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterOutlet } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkPageShellComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTabNavComponent,
  type RkConfirmation,
  type RkCrumb,
  type RkKpi,
  type RkTab,
} from '@shared/components/research-kit';

import {
  CANCEL_WORD,
  LAB_REASON,
  TRIGGER_LABELS,
  asPanel,
  cancelBlock,
  concerns,
  isLive,
  kindLabel,
  labFailure,
  outcomeState,
  rText,
  statusState,
  subjectLink,
  writeOutcome,
} from '../../model/lab.logic';
import { LabApiService } from '../../services/lab-api.service';
import { LabActivityService, LabContextService } from '../../services/lab-context.service';
import { LabInvestigationContext } from '../../services/lab-investigation-context';
import type { LabInterval } from '../../types/lab.types';

/**
 * One investigation (plan §5.12 "Investigation"): the header leads with the decision state and cost, then the tabs
 * Decision · Attribution · Trials. The only action is Cancel (lab.investigate; a reason and the typed CANCEL): it starts
 * no new evaluation. There is no action that records an outcome — the outcome is classified from the facts (§5.4).
 */
@Component({
  selector: 'app-lab-investigation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    RefreshButtonComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkPageShellComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RkTabNavComponent,
  ],
  providers: [LabInvestigationContext],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../../discovery/styles/sd.scss',
    '../../styles/lab.scss',
  ],
  template: `
    @let s = c.state();
    @if (c.investigation(); as inv) {
      <rk-page-shell
        [eyebrow]="eyebrow()"
        [title]="inv.questionTitle || 'Investigation #' + inv.investigationId"
        [trail]="trail()"
        [kpis]="kpis()"
        kpiLabel="The decision figures"
        [asOf]="c.readAt()"
        [source]="'alpha-lab/investigations/' + inv.investigationId"
        testId="lab-investigation"
        titleTestId="lab-inv-title"
      >
        <ng-container rkStatus>
          <rk-chip [state]="status()" testId="lab-inv-status" />
          <rk-chip [state]="outcome()" testId="lab-inv-outcome" />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="s.status === 'loading'" (refresh)="c.load()" />
          @if (cancellable()) {
            <rk-confirm-action
              label="Cancel investigation…"
              confirmLabel="Cancel investigation"
              cancelLabel="Keep it running"
              title="Cancel this investigation"
              summary="It starts no new evaluation. Trials already recorded stay recorded and counted; the outcome is still classified from what was measured (an interrupted investigation is not a scientific result)."
              [changes]="[
                'Investigation #' + inv.investigationId + ' stops: no new evaluation starts',
              ]"
              [unchanged]="[
                'Every trial already recorded (it stays counted against its family)',
                'The mandate, its budget and the question',
              ]"
              undo="Cannot be undone; a new investigation of the question can be opened inside its mandate."
              variant="destructive"
              [word]="cancelWord"
              [reason]="reasonSpec"
              [keepOpen]="true"
              [busy]="cancelling()"
              [error]="cancelError()"
              testId="lab-cancel"
              (confirmedWith)="cancel($event)"
            />
          } @else if (live() && block()) {
            <span class="small muted" data-testid="lab-cancel-blocked">{{ block() }}</span>
          }
        </ng-container>
        <p rkLede class="lede">
          {{ kind() }} · {{ trigger() }} — the outcome rule decides from the facts.
        </p>
        <ng-container rkNotice>
          @if (notice(); as n) {
            <p [class]="'notice notice--' + n.tone" role="status" data-testid="lab-inv-notice">
              <span>{{ n.text }}</span>
            </p>
          }
          @if (c.stale(); as st) {
            <p class="notice notice--warn" role="status" data-testid="lab-inv-stale">
              <span>Could not refresh — showing the record read earlier. {{ st }}</span>
            </p>
          }
          @if (inv.status === 'Refused') {
            <p class="notice notice--bad" role="status" data-testid="lab-inv-refusal">
              <span
                ><strong>Refused before any trial: nothing recorded.</strong>
                {{ inv.statusReason ?? '' }}</span
              >
            </p>
          } @else if (inv.status === 'Interrupted' && inv.statusReason) {
            <p class="notice notice--warn" role="status" data-testid="lab-inv-interrupted">
              <span
                ><strong>Interrupted — not a scientific result.</strong>
                {{ inv.statusReason }}</span
              >
            </p>
          }
        </ng-container>

        <rk-tab-nav label="Investigation" [tabs]="tabs()" testIdPrefix="lab-itab-" />
        <router-outlet />
      </rk-page-shell>
    } @else if (s.status === 'unavailable') {
      <p class="muted small m0" data-testid="lab-unavailable">
        Shown here once the engine serves the laboratory.
      </p>
    } @else if (s.status === 'loading') {
      <rk-skeleton shape="facts" [count]="6" label="Loading the investigation…" />
    } @else {
      <rk-state [panel]="panel()" (retry)="c.load()" />
    }
  `,
})
export class LabInvestigationPageComponent implements OnInit {
  readonly c = inject(LabInvestigationContext);
  private readonly ctx = inject(LabContextService);
  private readonly api = inject(LabApiService);
  private readonly activity = inject(LabActivityService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly cancelWord = CANCEL_WORD;
  readonly reasonSpec = { min: LAB_REASON.min, max: LAB_REASON.max };
  readonly panel = computed(() => asPanel(this.c.state()));
  readonly cancelling = signal(false);
  readonly cancelError = signal<string | null>(null);
  readonly notice = signal<{ tone: 'ok' | 'info' | 'warn'; text: string } | null>(null);

  readonly status = computed(() => statusState(this.c.investigation()?.status));
  readonly outcome = computed(() => {
    const i = this.c.investigation();
    return outcomeState(i?.outcome ?? null, i?.outcomeRaw ?? null, i?.status ?? null);
  });
  readonly kind = computed(() => kindLabel(this.c.investigation()?.kind));
  readonly trigger = computed(() => {
    const t = this.c.investigation()?.trigger;
    return t ? (TRIGGER_LABELS[t] ?? t) : 'trigger not sent';
  });
  readonly eyebrow = computed(() => {
    const i = this.c.investigation();
    if (!i) return '';
    const sub = subjectLink(i.subjectKind, i.subjectId);
    return `Investigation #${i.investigationId} · ${kindLabel(i.kind)}${sub ? ' · ' + sub.label : ''}`;
  });
  readonly live = computed(() => isLive(this.c.investigation()?.status));
  readonly block = computed(() => {
    const i = this.c.investigation();
    return i ? cancelBlock(i.status, this.ctx.canInvestigate(), this.ctx.module().kind) : null;
  });
  readonly cancellable = computed(() => !!this.c.investigation() && this.block() === null);

  readonly trail = computed<RkCrumb[]>(() => {
    const i = this.c.investigation();
    if (!i) return [];
    const t: RkCrumb[] = [];
    if (i.mandateId)
      t.push({
        kind: 'Mandate',
        label: `#${i.mandateId}`,
        route: ['/research-studio/intelligence/mandates', i.mandateId],
      });
    if (i.questionId)
      t.push({
        kind: 'Question',
        label: `#${i.questionId}`,
        route: ['/research-studio/intelligence/questions', i.questionId],
      });
    if (i.designRecordId)
      t.push({
        kind: 'Design record',
        label: `#${i.designRecordId}`,
        route: ['/research-studio/intelligence/designs', i.designRecordId],
      });
    const sub = subjectLink(i.subjectKind, i.subjectId);
    if (sub?.route) {
      const [kind, ...rest] = sub.label.split(' #');
      t.push({ kind: 'Subject', label: `${kind} #${rest.join(' #')}`, route: sub.route });
    }
    t.push({ kind: 'Investigation', label: `#${i.investigationId}` });
    return t;
  });

  /** The answer first (kit §1): the decision figures — idealised vs realistic against the minimum gain, and the episodes. Cost lives in the Decision tab's "Cost and records". */
  readonly kpis = computed<RkKpi[]>(() => {
    const i = this.c.investigation();
    if (!i) return [];
    const f = i.outcomeFacts;
    const pending = this.live() ? 'not yet' : 'not recorded';
    const gain = f?.minimumUsefulGain ?? null;
    const iv = (x: LabInterval | null | undefined) =>
      x ? `95 %: ${rText(x.low)} to ${rText(x.high)}` : 'interval not recorded';
    const tone = (x: LabInterval | null | undefined): RkKpi['tone'] =>
      x && gain !== null && x.low !== null ? (x.low > gain ? 'ok' : 'warn') : undefined;
    return [
      {
        label: 'Idealised (no costs)',
        value: f?.idealised ? rText(f.idealised.estimate) : pending,
        caption: f?.idealised ? iv(f.idealised) : undefined,
        tone: tone(f?.idealised),
        testId: 'lab-kpi-idealised',
      },
      {
        label: 'Realistic (every cost)',
        value: f?.realistic ? rText(f.realistic.estimate) : pending,
        caption: f?.realistic ? iv(f.realistic) : undefined,
        tone: tone(f?.realistic),
        testId: 'lab-kpi-realistic',
      },
      {
        label: 'Minimum useful gain',
        value: gain === null ? pending : rText(gain),
        caption: 'the bar both are held against',
        testId: 'lab-kpi-gain',
      },
      {
        label: 'Independent episodes',
        value: f?.independentEpisodes ?? pending,
        caption:
          f?.minimumEpisodes === null || f?.minimumEpisodes === undefined
            ? undefined
            : `at least ${f.minimumEpisodes} needed`,
        tone:
          f?.independentEpisodes != null &&
          f?.minimumEpisodes != null &&
          f.independentEpisodes < f.minimumEpisodes
            ? 'warn'
            : undefined,
        testId: 'lab-kpi-episodes',
      },
    ];
  });

  readonly tabs = computed<RkTab[]>(() => {
    const base = `/research-studio/lab/investigations/${this.c.id()}`;
    return [
      { path: base, label: 'Decision', exact: true, testId: 'lab-itab-decision' },
      { path: `${base}/attribution`, label: 'Attribution', testId: 'lab-itab-attribution' },
      { path: `${base}/trials`, label: 'Trials', testId: 'lab-itab-trials' },
    ];
  });

  ngOnInit(): void {
    this.c.id.set(Number(this.route.snapshot.paramMap.get('id')));
    this.c.load();
    const sub = this.activity.changes('investigation').subscribe((t) => {
      if (!concerns(t, 'lab-investigation', this.c.id())) return;
      if (t.cause === 'poll' && !this.live()) return;
      this.c.load(true);
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  cancel(conf: RkConfirmation): void {
    const i = this.c.investigation();
    if (!i || this.cancelling()) return;
    this.cancelError.set(null);
    this.notice.set(null);
    this.cancelling.set(true);
    this.api.cancel(i.investigationId, conf.reason ?? '', i.version).subscribe({
      next: (r) => {
        const o = writeOutcome(r);
        if (o.kind === 'done') {
          this.notice.set({ tone: 'ok', text: 'Cancelled: no new evaluation starts.' });
          this.c.load();
        } else if (o.kind === 'pending') this.notice.set({ tone: 'info', text: o.text });
        else if (o.kind === 'conflict') {
          this.notice.set({ tone: 'warn', text: o.text });
          this.c.load();
        } else this.cancelError.set(o.text);
        this.cancelling.set(false);
      },
      error: (e) => {
        const f = labFailure(e, 'investigation', 'The investigation could not be cancelled.');
        this.cancelError.set(f.message ?? 'The investigation could not be cancelled.');
        this.cancelling.set(false);
      },
    });
  }
}
