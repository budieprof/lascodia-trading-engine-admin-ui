import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import {
  RkChipComponent,
  RkPageShellComponent,
  utcStamp,
  type RkCrumb,
  type RkFact,
} from '@shared/components/research-kit';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { SdAsOfComponent } from '../../components/sd-asof/sd-asof.component';
import {
  SdRailComponent,
  type SdHint,
  type SdRelated,
} from '../../components/sd-rail/sd-rail.component';
import { SdRetirementViewComponent } from '../../components/sd-retirement-view/sd-retirement-view.component';
import { SdStateComponent } from '../../components/sd-state/sd-state.component';
import {
  DOSSIER_AREA,
  EXECUTION_AREA,
  INVESTIGATIONS_AREA,
  RI_STOP,
  SITUATION_MEANING,
  asOfParams,
  canProposeFrom,
  checkOutcomeState,
  checksOf,
  idsOf,
  isAwaiting,
  kvRows,
  mandatoryState,
  responseText,
  reviewState,
  situationState,
  strategyLabel,
  triggerText,
  withHidden,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import type { StrategyRetirement } from '../../types/dossier.types';

/**
 * One retirement review (`GET retirements/{id}?asOf`, smx.read): did the lifecycle's protection act (the mandatory
 * response leads), which of the five situations (or insufficient evidence) this is, on which checks, what was learned
 * and what would reopen it. As of an instant before the diagnosis it reads awaiting; the instant is in the URL and on
 * every link out. `smx.manage` may propose a rehabilitation from a diagnosed review — shown disabled with the reason
 * otherwise.
 */
@Component({
  selector: 'app-sd-retirement',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkPageShellComponent,
    RefreshButtonComponent,
    SdAsOfComponent,
    SdRailComponent,
    SdRetirementViewComponent,
    SdStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../../styles/sd.scss'],
  template: `
    @if (state().data; as r) {
      <rk-page-shell
        [eyebrow]="
          'Retirement review #' + r.id + ' · ' + trig(r.trigger) + ' · ' + stamp(r.triggeredAtUtc)
        "
        [title]="r.summary || 'Review of ' + strategyOf(r)"
        [lede]="lede()"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [asOf]="asOf() ?? readAt()"
        [source]="'retirements/' + r.id + (asOf() ? ' · only what was known then' : '')"
        [rail]="true"
        railLabel="Related records and what this means"
        titleTestId="sd-rv-title"
      >
        <ng-container rkStatus>
          <rk-chip [state]="mandatory(r.mandatoryResponse)" />
          @if (awaiting(r)) {
            <span [attr.data-testid]="'sd-ret-awaiting-' + r.id"
              ><rk-chip [state]="headline(r)"
            /></span>
          } @else {
            <span [attr.data-testid]="'sd-ret-situation-' + r.id"
              ><rk-chip [state]="headline(r)"
            /></span>
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <a
            class="btn btn-sm"
            [routerLink]="[area, 'rehabilitations']"
            [queryParams]="{ retirementId: r.id }"
            [attr.data-testid]="'sd-ret-rehabs-' + r.id"
            >Rehabilitations answering it</a
          >
          @if (canManage) {
            <a
              class="btn btn-sm"
              [routerLink]="[investigations, 'ask']"
              [queryParams]="{ strategyId: r.strategyId }"
              data-testid="sd-rv-investigate"
              >Investigate…</a
            >
          }
          @if (canManage && proposable(r)) {
            <a
              class="btn btn-sm btn-primary"
              [routerLink]="[area, 'rehabilitations', 'propose']"
              [queryParams]="{ retirementId: r.id }"
              [attr.data-testid]="'sd-ret-propose-' + r.id"
              >Propose a rehabilitation…</a
            >
          } @else {
            <span class="sd-off" [attr.data-testid]="'sd-ret-propose-off-' + r.id">
              <button type="button" class="btn btn-sm" disabled>Propose a rehabilitation…</button>
              <span class="why">
                @if (!canManage) {
                  needs <code>smx.manage</code>
                } @else if (awaiting(r)) {
                  not diagnosed yet
                } @else {
                  {{ sitLabel(r.situation) }} is not answered by a rehabilitation
                }
              </span>
            </span>
          }
        </ng-container>

        <div rkNotice class="sd-stack">
          <app-sd-asof
            [value]="asOf()"
            [read]="readAt()"
            inputTestId="sd-rv-asof"
            shownTestId="sd-rv-asof-shown"
            nowTestId="sd-rv-asof-now"
            (changed)="setAsOf($event)"
          />
          @if (stale(); as m) {
            <p class="notice notice--warn" role="status" data-testid="sd-stale">
              <span
                >Could not refresh: {{ m }} Showing the review read at {{ stamp(readAt()) }}.</span
              >
            </p>
          }
        </div>

        <app-sd-retirement-view [review]="r" />

        <app-sd-rail rkRail [related]="related()" [hints]="hints()" testId="sd-rv-related">
          <rk-chip kind="fact" key="review" [label]="'#' + r.id" [mono]="true" />
          <rk-chip kind="fact" key="trigger" [label]="r.triggerKey" [mono]="true" />
          @if (!awaiting(r)) {
            <rk-chip kind="fact" key="diagnoser" [label]="r.diagnoserVersion" [mono]="true" />
          }
          <rk-chip kind="fact" key="known" [label]="stamp(r.knownAtUtc)" />
        </app-sd-rail>
      </rk-page-shell>
    } @else {
      <div class="panel__head">
        <h2>Retirement review #{{ id() }}</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <app-sd-asof
        [value]="asOf()"
        inputTestId="sd-rv-asof"
        nowTestId="sd-rv-asof-now"
        (changed)="setAsOf($event)"
      />
      <app-sd-state
        [state]="state()"
        skeleton="facts"
        [skeletonCount]="8"
        loadingLabel="Loading the review…"
        emptyText="The engine returned nothing for this review."
        (retry)="load()"
      />
    }
  `,
})
export class SdRetirementPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = DOSSIER_AREA;
  readonly investigations = INVESTIGATIONS_AREA;
  readonly trig = triggerText;
  readonly mandatory = mandatoryState;
  readonly headline = reviewState;
  readonly awaiting = isAwaiting;
  readonly proposable = canProposeFrom;
  readonly id = signal('');
  readonly asOf = signal<string | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null>(null);
  readonly stale = signal<string | null>(null);
  readonly state = signal<PanelState<StrategyRetirement>>(IDLE);

  readonly lede = computed(() => {
    const r = this.state().data;
    if (!r) return null;
    if (isAwaiting(r))
      return 'The lifecycle’s protection is not yet in effect, so nothing is diagnosed. SX-4 only reads: it never pauses, resumes or retires.';
    const meaning = SITUATION_MEANING[r.situation ?? ''] ?? '';
    return `${meaning} Response the rules take: ${responseText(r.response)} — named, never done here.`;
  });

  /** The engine's name and symbol of the reviewed strategy ("#id (not found)" only when the engine says so). */
  strategyOf(r: StrategyRetirement): string {
    return strategyLabel(r.strategyId, r.strategyName, r.strategySymbol, r.strategyNameState);
  }

  readonly trail = computed<RkCrumb[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const out: RkCrumb[] = [
      { kind: 'Strategy', label: this.strategyOf(r), route: ['/strategies', r.strategyId] },
      {
        kind: 'Dossier',
        label: r.strategyName ?? `#${r.strategyId}`,
        route: [DOSSIER_AREA, 'strategies', r.strategyId],
      },
    ];
    if (r.admissionRecordId)
      out.push({
        kind: 'Admission',
        label: `v${r.admissionVersion ?? '?'} (revisited)`,
        route: [DOSSIER_AREA, 'admissions', r.admissionRecordId],
      });
    out.push({ kind: 'Review', label: `#${r.id}` });
    return out;
  });

  readonly facts = computed<RkFact[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const detail = kvRows(r.mandatoryResponseDetail)
      .map((x) => `${x.label}: ${x.text}`)
      .join(' · ');
    return [
      {
        label: 'Trigger',
        value: r.triggerDetail || triggerText(r.trigger),
        aside: r.triggerKey,
        wide: false,
      },
      { label: 'Triggered', value: utcStamp(r.triggeredAtUtc) },
      {
        label: 'Mandatory response',
        value: mandatoryState(r.mandatoryResponse).label,
        aside: detail || undefined,
        hint: 'What the lifecycle did, and when (mandatoryResponseDetail).',
      },
      {
        label: 'Diagnosed',
        value: r.diagnosedAtUtc ? utcStamp(r.diagnosedAtUtc) : null,
        empty: 'not yet',
        aside: r.diagnosedAtUtc ? r.diagnoserVersion : undefined,
      },
      {
        label: 'Admission revisited',
        value: r.admissionRecordId
          ? `Record #${r.admissionRecordId} (v${r.admissionVersion ?? '?'})`
          : null,
        route: r.admissionRecordId ? [DOSSIER_AREA, 'admissions', r.admissionRecordId] : undefined,
        empty: 'none',
      },
      {
        label: 'SX-5 divergence',
        value: r.executionDivergenceId ? `Divergence #${r.executionDivergenceId}` : null,
        route: r.executionDivergenceId
          ? [EXECUTION_AREA, 'divergences', r.executionDivergenceId]
          : undefined,
        empty: 'none',
      },
      {
        label: 'SX-5 route',
        value: r.executionRouteId ? `Route #${r.executionRouteId}` : null,
        aside: r.executionRouteId ? 'open it from Related records' : undefined,
        empty: 'none',
      },
      { label: 'Known', value: utcStamp(r.knownAtUtc) },
    ];
  });

  readonly related = computed<SdRelated[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const q = asOfParams(this.asOf());
    const out: SdRelated[] = [
      { kind: 'Strategy', label: this.strategyOf(r), route: ['/strategies', r.strategyId] },
      {
        kind: 'Dossier',
        label: r.strategyName ?? `#${r.strategyId}`,
        route: [DOSSIER_AREA, 'strategies', r.strategyId],
        query: q,
      },
    ];
    if (r.admissionRecordId)
      out.push({
        kind: 'Admission revisited',
        label: `Record #${r.admissionRecordId} (v${r.admissionVersion ?? '?'})`,
        route: [DOSSIER_AREA, 'admissions', r.admissionRecordId],
      });
    if (r.executionDivergenceId)
      out.push({
        kind: 'SX-5 divergence',
        label: `#${r.executionDivergenceId}`,
        route: [EXECUTION_AREA, 'divergences', r.executionDivergenceId],
        query: q,
      });
    if (r.executionRouteId)
      out.push({
        kind: 'SX-5 route',
        label: `#${r.executionRouteId}`,
        route: [EXECUTION_AREA, 'routes'],
        query: { id: r.executionRouteId },
        testId: 'sd-rv-route',
      });
    out.push({
      kind: 'SX-5 decomposition',
      label: 'Execution cost of this strategy',
      route: [EXECUTION_AREA, 'strategy'],
      query: { strategyId: r.strategyId, ...q },
    });
    for (const s of idsOf(r.researchStopIds))
      out.push({ kind: 'RI-10 stop', label: `#${s}`, route: [RI_STOP, s] });
    out.push(
      {
        kind: 'SX-6 investigations',
        label: 'Investigations of this strategy',
        route: [INVESTIGATIONS_AREA],
        query: { strategyId: r.strategyId, ...q },
      },
      {
        kind: 'Rehabilitations',
        label: 'Answering this review',
        route: [DOSSIER_AREA, 'rehabilitations'],
        query: { retirementId: r.id },
      },
    );
    if (r.situation === 'BetterUseOfCapacity')
      out.push({
        kind: 'PI comparison',
        label: 'not linked — the review carries no comparison id',
      });
    return out;
  });

  readonly hints = computed<SdHint[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const out: SdHint[] = [];
    if (isAwaiting(r)) {
      out.push({
        tone: 'warn',
        text: 'Awaiting the mandatory response: no diagnosis until the protection is in effect.',
      });
    } else {
      const c = checksOf(r.checks);
      const failed = c.filter((x) => checkOutcomeState(x.outcome).tone === 'bad').length;
      if (c.length)
        out.push({ tone: failed ? 'bad' : 'ok', text: `${failed} of ${c.length} checks failed.` });
      if (r.situation === 'InsufficientEvidence')
        out.push({ tone: 'warn', text: 'Insufficient evidence is never a retirement claim.' });
      out.push(
        canProposeFrom(r)
          ? {
              tone: 'info',
              text: 'A rehabilitation may answer this review — as a NEW paused draft; the engine decides eligibility.',
            }
          : {
              tone: 'neutral',
              text: `${situationState(r.situation).label}: a rehabilitation does not answer this situation.`,
            },
      );
    }
    return out.slice(0, 3);
  });

  ngOnInit(): void {
    const snap = this.route.snapshot;
    this.id.set(snap.paramMap.get('id') ?? '');
    this.asOf.set(asOfIso(snap.queryParamMap?.get('asOf')));
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('retirements')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  sitLabel(s: string | null): string {
    return situationState(s).label;
  }

  /** As-of → URL (`?asOf=`) and a re-read. */
  setAsOf(iso: string | null): void {
    this.asOf.set(iso);
    void this.router
      .navigate([], { queryParams: { asOf: iso }, queryParamsHandling: 'merge', replaceUrl: true })
      .catch(() => undefined);
    this.load();
  }

  load(quiet = false): void {
    const id = positiveId(this.id());
    if (id === null) {
      this.state.set({ status: 'notFound', data: null, message: 'No such review id.' });
      return;
    }
    const keep = quiet && this.state().status === 'ready';
    this.loading.set(true);
    if (!keep) this.state.set(LOADING);
    this.api.retirement(id, this.asOf()).subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = withHidden(envelopeState(r, 'The review could not be read.'), 'review');
        if (keep && next.status !== 'ready') {
          this.stale.set(next.message ?? 'no answer.');
          return;
        }
        this.stale.set(null);
        this.readAt.set(new Date().toISOString());
        this.state.set(next);
      },
      error: (e) => {
        this.loading.set(false);
        const next = withHidden(
          failureState<StrategyRetirement>(e, 'The review could not be read.'),
          'review',
        );
        if (keep) {
          this.stale.set(next.message ?? 'no answer.');
          return;
        }
        this.state.set(next);
      },
    });
  }
}
