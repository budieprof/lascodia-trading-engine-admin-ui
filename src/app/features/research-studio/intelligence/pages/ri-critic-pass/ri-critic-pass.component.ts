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
  RkSkeletonComponent,
  RkStateComponent,
  shortSha,
  utcStamp,
  type RkCrumb,
  type RkKpi,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiRailComponent, RiRefComponent, RiStaleComponent } from '../../components/ri-kit';
import type { RiHint, RiProvenance } from '../../components/ri-kit';
import { RiPassViewComponent } from '../../components/ri-pass-view/ri-pass-view.component';
import { SEVERITY_SCALE_TEXT, objectionsOf, severityWords } from '../../model/ri-design';
import { INTEL, crumb, related, relatedRows, riTrail, type RiRelated } from '../../model/ri-links';
import { riState } from '../../model/ri-states';
import { agreementState, independenceWords, passTitle } from '../../model/ri-view-design';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiDesignApiService } from '../../services/ri-design-api.service';
import type { ResearchCriticPass } from '../../types/ri-design.types';

/** The blind pass a challenge page reads: its own state, so a failed lookup never looks like "none recorded". */
type BlindRead =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; pass: ResearchCriticPass | null }
  | { status: 'error'; message: string };

/**
 * One Critic pass (`GET critic-passes/{id}`, intel.read). A challenge pass also shows its iteration's BLIND pass first —
 * read from `critic-passes/list?investigationId=&pass=Blind` — so the reconstruction made without the recommendation is
 * always read before the challenge that saw it. The blind read has its own loading and error states (a failure is not
 * "none recorded"); the space it takes is held while it loads so nothing jumps.
 */
@Component({
  selector: 'app-ri-critic-pass',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiPassViewComponent,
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
      .sections {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="facts" [count]="6" label="Loading the Critic pass…" />
      </div>
    } @else if (!state().data) {
      <rk-state
        [panel]="state()"
        [title]="state().status === 'notFound' ? 'Hidden from you or does not exist' : null"
        (retry)="load()"
        emptyText="The engine returned nothing for this pass."
      />
      <p class="small">
        <a [routerLink]="[intel, 'design']">All design and critique records</a>
      </p>
    }
    @if (state().data; as p) {
      <rk-page-shell
        [eyebrow]="
          'Critic pass #' +
          p.id +
          ' · iteration ' +
          p.iteration +
          ' · ' +
          (p.pass === 'Blind' ? 'Blind' : 'Challenge')
        "
        [title]="title()"
        [trail]="trail()"
        [kpis]="kpis()"
        kpiLabel="Objections at a glance"
        [asOf]="readAt()"
        [source]="'recorded ' + stamp(p.recordedAtUtc ?? p.createdAtUtc)"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-cp-summary"
      >
        <ng-container rkStatus>
          <rk-chip [state]="status()" />
          @if (p.pass !== 'Blind') {
            <rk-chip [state]="agreement()" />
          }
          <rk-chip kind="fact" key="independence" [label]="independence(p.independence)" />
          @if (p.resolutionId !== null && p.resolutionId !== undefined) {
            <span data-testid="ri-cp-resolution"
              >used by <app-ri-ref kind="critic-resolution" [id]="p.resolutionId"
            /></span>
          } @else if (p.resolutionLink === 'none') {
            <span class="small muted" data-testid="ri-cp-resolution"
              >no resolution has used this pass yet</span
            >
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
        </ng-container>
        <p rkLede class="lede">
          @if (p.pass === 'Blind') {
            The Critic's reconstruction of the claim, made without seeing the recommendation.
          } @else {
            Pass 1 is shown first: it was made without the recommendation. Pass 2 then challenged
            the recommendation it saw.
          }
          Read only — the loop resolves the critique on its own.
        </p>
        <ng-container rkNotice>
          <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load(true)" />
        </ng-container>

        <div class="sections">
          @if (p.pass !== 'Blind') {
            @switch (blind().status) {
              @case ('ready') {
                @if (blindPass(); as b) {
                  <app-ri-pass-view [pass]="b" />
                } @else {
                  <p class="small warn" role="note" data-testid="ri-cp-no-blind">
                    No blind pass is recorded for iteration {{ p.iteration }}.
                  </p>
                }
              }
              @case ('error') {
                <div data-testid="ri-cp-blind-error">
                  <rk-state
                    status="error"
                    [compact]="true"
                    title="The blind pass could not be read"
                    [message]="blindError()"
                    (retry)="loadBlind(p)"
                  />
                </div>
              }
              @default {
                <rk-skeleton shape="facts" [count]="4" label="Loading the blind pass…" />
              }
            }
          }
          <app-ri-pass-view [pass]="p" [link]="false" />
        </div>

        <ng-container rkRail>
          <app-ri-rail
            [related]="links()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-cp"
          />
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class RiCriticPassPageComponent implements OnInit {
  private readonly api = inject(RiDesignApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly independence = independenceWords;
  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchCriticPass>>(IDLE);
  readonly blind = signal<BlindRead>({ status: 'idle' });
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);

  readonly blindPass = computed(() => {
    const b = this.blind();
    return b.status === 'ready' ? b.pass : null;
  });
  readonly blindError = computed(() => {
    const b = this.blind();
    return b.status === 'error' ? b.message : null;
  });
  readonly title = computed(() => passTitle(this.state().data?.pass ?? ''));
  readonly status = computed(() => riState('criticPass', this.state().data?.status ?? null));
  readonly agreement = computed(() =>
    agreementState(this.state().data?.agreesWithRecommendation ?? null),
  );
  readonly objections = computed(() => objectionsOf(this.state().data?.objections));

  readonly trail = computed<RkCrumb[]>(() => {
    const p = this.state().data;
    if (!p) return [];
    return riTrail(
      [
        crumb('investigation', p.investigationId, {
          label: `#${p.investigationId} · iteration ${p.iteration}`,
        }),
        crumb('design', p.designRecordId),
        crumb('critic-resolution', p.resolutionId ?? null),
      ],
      { kind: 'critic-pass', label: `#${p.id}` },
    );
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const p = this.state().data;
    if (!p || p.pass === 'Blind') return [];
    const o = this.objections();
    const sev = o.map((x) => x.severity).filter((x): x is number => x !== null);
    return [
      { label: 'Objections', value: o.length, caption: 'raised by the challenge' },
      {
        label: 'Blocking',
        value: o.filter((x) => x.blocking).length,
        caption: `of ${o.length}`,
        tone: o.some((x) => x.blocking) ? 'bad' : undefined,
      },
      {
        label: 'Reversing',
        value: o.filter((x) => x.reversing).length,
        caption: `of ${o.length} — would change the action`,
        tone: o.some((x) => x.reversing) ? 'warn' : undefined,
      },
      {
        label: 'Highest severity',
        value: sev.length ? severityWords(Math.max(...sev)) : null,
        caption: sev.length
          ? `${Math.max(...sev)} on the engine’s scale (${SEVERITY_SCALE_TEXT})`
          : 'none stated',
      },
    ];
  });

  readonly links = computed<RiRelated[]>(() => {
    const p = this.state().data;
    if (!p) return [];
    return relatedRows([
      related('investigation', p.investigationId, `iteration ${p.iteration}`),
      related('design', p.designRecordId),
      related('finding', p.findingId),
      related('run', p.agentRunId, 'Critic'),
      p.pass !== 'Blind'
        ? related('critic-pass', this.blindPass()?.id ?? null, 'blind pass')
        : null,
      // Engine gaps/ri: the resolution that used this pass, by id; an older engine sends no link (the filtered list stays).
      p.resolutionId != null
        ? related('critic-resolution', p.resolutionId, 'the resolution that used this pass')
        : p.resolutionLink === 'none'
          ? {
              kind: 'Critique resolution',
              label: 'none',
              aside: 'no resolution has used this pass yet',
            }
          : {
              kind: 'Resolutions',
              label: `for investigation #${p.investigationId}`,
              route: [INTEL, 'design'],
              query: { investigationId: p.investigationId },
              aside: 'the resolution that used this pass',
            },
      p.deliverableId
        ? { kind: 'Deliverable', label: `#${p.deliverableId}`, aside: 'on the investigation' }
        : null,
    ]);
  });

  readonly hints = computed<RiHint[]>(() => {
    const p = this.state().data;
    if (!p) return [];
    const out: RiHint[] = [];
    if (p.status === 'Failed')
      out.push({
        tone: 'bad',
        text: `The pass failed${p.failedReason ? `: ${p.failedReason}` : ''}.`,
      });
    if (p.pass === 'Blind') {
      out.push({
        tone: 'info',
        text: `Made without the recommendation; its provisional conclusion: ${p.provisionalConclusion ?? 'not stated'}.`,
      });
    } else {
      const blocking = this.objections().filter((o) => o.blocking).length;
      if (blocking)
        out.push({
          tone: 'bad',
          text: `${blocking} blocking objection(s). The objection register on the investigation is the authority on what holds the action.`,
        });
      if (p.agreesWithRecommendation === false)
        out.push({ tone: 'warn', text: 'The challenge disagrees with the recommendation.' });
    }
    return out.slice(0, 3);
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const p = this.state().data;
    if (!p) return [];
    return [
      { key: 'record', label: `#${p.id}`, mono: true },
      { key: 'shown', label: shortSha(p.shownDigest), mono: true },
      { key: 'prompt', label: p.promptVersion, mono: true },
      { key: 'created', label: utcStamp(p.createdAtUtc) },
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
      this.state.set({ status: 'notFound', data: null, message: 'No such pass id.' });
      return;
    }
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.refreshError.set(null);
    this.api.criticPass(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The pass could not be read.');
        if (quiet && s.status !== 'ready' && this.state().data) {
          this.refreshError.set(s.message ?? 'The pass could not be read.');
          return;
        }
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
        if (s.data && s.data.pass !== 'Blind') this.loadBlind(s.data, quiet);
        else this.blind.set({ status: 'idle' });
      },
      error: (e) => {
        this.loading.set(false);
        if (quiet && this.state().data) {
          this.refreshError.set(failureState(e, 'The pass could not be read.').message);
          return;
        }
        this.state.set(failureState(e, 'The pass could not be read.'));
      },
    });
  }

  loadBlind(p: ResearchCriticPass, quiet = false): void {
    if (!quiet || this.blind().status !== 'ready') this.blind.set({ status: 'loading' });
    this.api
      .criticPasses({ investigationId: p.investigationId, pass: 'Blind', itemCountPerPage: 50 })
      .subscribe({
        next: (r) => {
          if (!r?.status) {
            this.blind.set({
              status: 'error',
              message: r?.message || 'The engine refused the read.',
            });
            return;
          }
          const same = (r.data?.data ?? []).filter((x) => x.iteration === p.iteration);
          this.blind.set({ status: 'ready', pass: same.sort((a, b) => b.id - a.id)[0] ?? null });
        },
        error: (e) =>
          this.blind.set({
            status: 'error',
            message:
              failureState(e, 'The blind pass could not be read.').message ??
              'The blind pass could not be read.',
          }),
      });
  }
}
