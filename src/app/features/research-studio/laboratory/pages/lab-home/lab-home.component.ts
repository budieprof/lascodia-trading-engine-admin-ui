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

import type { PagedData } from '@core/api/api.types';
import { appStorage } from '@core/storage/app-storage';
import { LOADING } from '@features/research-studio/model/panel-state';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  switchState,
  utcStamp,
  type RkConfirmation,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';

import {
  CHANGE_WORD,
  KIND_LABELS,
  LAB_REASON,
  OUTCOME_LABELS,
  SWITCH_HINTS,
  SWITCH_LABELS,
  TRIGGER_LABELS,
  anyLive,
  asPanel,
  budgetText,
  computeText,
  countText,
  draftOf,
  filterOf,
  filterQuery,
  kindLabel,
  labEnvelope,
  labFailure,
  linkText,
  outcomeState,
  settingsChange,
  settingsDiff,
  statusState,
  switchSource,
  writeOutcome,
  type LabListFilter,
  type LabState,
  type SettingsDraft,
} from '../../model/lab.logic';
import { LabApiService } from '../../services/lab-api.service';
import { LabActivityService, LabContextService } from '../../services/lab-context.service';
import {
  LAB_INVESTIGATION_KINDS,
  LAB_INVESTIGATION_STATUSES,
  LAB_OUTCOMES,
  LAB_SWITCHES,
  type LabInvestigationSummary,
  type LabSwitch,
} from '../../types/lab.types';

/** The last list filter, per person and organisation (`appStorage`), used when the page opens without one in the URL. */
export const LAB_FILTER_KEY = 'lascodia.alphaLab.investigationsFilter';

/**
 * The laboratory's landing page (plan §5.12 "Laboratory"): every investigation — the question, the closest prior result
 * the freshness check found, the outcome, trials, cost and the mandate's remaining budget — filtered by kind, outcome and
 * status (kept in the URL), and the organisation's switches (lab.admin changes them with a reason and the typed CHANGE).
 * Investigations are opened by agents, schedules and the no-survivor hook inside a mandate: nothing here is required.
 */
@Component({
  selector: 'app-lab-home',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../../discovery/styles/sd.scss',
    '../../styles/lab.scss',
  ],
  template: `
    <rk-page-shell
      eyebrow="Alpha Research Laboratory · investigations"
      title="Investigations"
      [kpis]="kpis()"
      kpiLabel="Investigations on this page"
      [asOf]="readAt()"
      source="alpha-lab/investigations"
      testId="lab-home"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="state().status === 'loading'" (refresh)="load()" />
      </ng-container>
      <p rkLede class="lede">
        One investigation per question: where a planted or expected effect was lost, or how well the
        evaluator recovers a known effect. Each ends in one of four decisions, classified from its
        facts, with its cost and the condition that would reopen it.
        <strong>It runs on its own inside a mandate — nothing here waits for you.</strong>
      </p>

      <rk-section
        title="Every investigation"
        [count]="pager()?.totalItemCount ?? null"
        countNoun="investigations"
        [flush]="rows().length > 0"
        testId="lab-investigations"
      >
        <div rkToolbar class="toolbar">
          <label class="small"
            >Kind
            <select
              class="input"
              [ngModel]="filter().kind"
              (ngModelChange)="setFilter({ kind: $event })"
              data-testid="lab-f-kind"
            >
              <option value="">Any</option>
              @for (k of kinds; track k) {
                <option [value]="k">{{ kindLabels[k] ?? k }}</option>
              }
            </select>
          </label>
          <label class="small"
            >Outcome
            <select
              class="input"
              [ngModel]="filter().outcome"
              (ngModelChange)="setFilter({ outcome: $event })"
              data-testid="lab-f-outcome"
            >
              <option value="">Any</option>
              @for (o of outcomes; track o) {
                <option [value]="o">{{ outcomeLabels[o] }}</option>
              }
            </select>
          </label>
          <label class="small"
            >Status
            <select
              class="input"
              [ngModel]="filter().status"
              (ngModelChange)="setFilter({ status: $event })"
              data-testid="lab-f-status"
            >
              <option value="">Any</option>
              @for (s of statuses; track s) {
                <option [value]="s">{{ s }}</option>
              }
            </select>
          </label>
        </div>
        @let s = state();
        @if (s.status === 'unavailable') {
          <rk-state status="unavailable" [message]="s.message" testId="lab-unavailable" />
        } @else if (s.status === 'loading' && !rows().length) {
          <rk-skeleton shape="table" [count]="6" label="Loading investigations…" />
        } @else if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Investigations table">
            <table class="rk-table" data-testid="lab-investigation-table">
              <caption class="sr-only">
                Investigations
              </caption>
              <thead>
                <tr>
                  <th scope="col">Investigation</th>
                  <th scope="col">Question</th>
                  <th scope="col">Closest prior result</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="num">Trials</th>
                  <th scope="col">Cost</th>
                  <th scope="col">Remaining budget</th>
                  <th scope="col">Opened (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.investigationId) {
                  <tr [attr.data-testid]="'lab-row-' + r.investigationId">
                    <th scope="row" class="wrap">
                      <a [routerLink]="['/research-studio/lab/investigations', r.investigationId]"
                        >Investigation #{{ r.investigationId }}</a
                      >
                      <div class="cell-sub">{{ kind(r.kind) }}</div>
                      @if (r.trigger) {
                        <div class="cell-sub">{{ trigger(r.trigger) }}</div>
                      }
                    </th>
                    <td class="wrap">
                      @if (r.questionId) {
                        <a
                          [routerLink]="['/research-studio/intelligence/questions', r.questionId]"
                          >{{ r.questionTitle || 'Question #' + r.questionId }}</a
                        >
                      } @else {
                        <span class="muted">not sent</span>
                      }
                      @if (r.mandateId) {
                        <div class="cell-sub">mandate #{{ r.mandateId }}</div>
                      }
                    </td>
                    <td class="wrap" [attr.data-testid]="'lab-prior-' + r.investigationId">
                      @if (r.closestPrior.state === 'linked' && r.closestPrior.findingId) {
                        <a
                          [routerLink]="[
                            '/research-studio/intelligence/findings',
                            r.closestPrior.findingId,
                          ]"
                          >{{ r.closestPrior.summary || 'Finding #' + r.closestPrior.findingId }}</a
                        >
                      } @else if (r.closestPrior.state === 'linked' && r.closestPrior.summary) {
                        {{ r.closestPrior.summary }}
                      } @else {
                        <span class="muted">{{ link(r.closestPrior.state) }}</span>
                      }
                    </td>
                    <td class="wrap">
                      <rk-chip
                        [state]="outcome(r)"
                        size="sm"
                        [testId]="'lab-outcome-' + r.investigationId"
                      />
                      @if (r.outcomeReason) {
                        <div class="cell-sub">{{ r.outcomeReason }}</div>
                      }
                    </td>
                    <td>
                      <rk-chip
                        [state]="status(r.status)"
                        size="sm"
                        [testId]="'lab-status-' + r.investigationId"
                      />
                    </td>
                    <td class="num">{{ r.trialCount ?? 'not recorded' }}</td>
                    <td class="wrap">
                      {{ compute(r.computeSeconds) }} compute
                      <div class="cell-sub">
                        {{ tokens(r.llmTokens) }} · {{ compute(r.elapsedSeconds) }} elapsed
                      </div>
                    </td>
                    <td class="wrap" [attr.data-testid]="'lab-budget-' + r.investigationId">
                      {{ budget(r) }}
                    </td>
                    <td>{{ stamp(r.createdAtUtc) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (pages() > 1) {
            <nav class="pager" aria-label="Investigation pages" style="padding: 0 14px 10px">
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="filter().page <= 1"
                (click)="setFilter({ page: filter().page - 1 }, false)"
              >
                Previous
              </button>
              <span>Page {{ filter().page }} of {{ pages() }}</span>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="filter().page >= pages()"
                (click)="setFilter({ page: filter().page + 1 }, false)"
              >
                Next
              </button>
            </nav>
          }
        } @else {
          <rk-state
            [panel]="panel()"
            emptyText="No investigation yet. An agent inside a mandate, a schedule, or a campaign that ends with no survivor (when that switch is on) opens one."
            (retry)="load()"
          />
        }
      </rk-section>

      <rk-section
        title="Laboratory switches"
        anchor="lab-switches"
        hint="Everything ships off. Effective = platform AND organisation AND not paused."
        testId="lab-switches"
        [flush]="!!ctx.settings()"
      >
        <div rkToolbar class="toolbar">
          @if (ctx.settings() && ctx.canAdmin()) {
            <rk-confirm-action
              label="Change switches…"
              title="Change the laboratory switches"
              summary="Only the switches you change are sent, with your reason. The platform's switches are not changed here."
              [changes]="diff()"
              [unchanged]="['Records already made; mandates, budgets and data rights']"
              undo="Change them back the same way."
              [word]="changeWord"
              [reason]="reasonSpec"
              [confirmDisabled]="!diff().length"
              [keepOpen]="true"
              [busy]="saving()"
              [error]="saveError()"
              [beforeOpen]="resetDraft"
              testId="lab-switches-change"
              (confirmedWith)="save($event)"
            >
              <fieldset class="switch-form" data-testid="lab-switches-form">
                <legend class="small">
                  This organisation's values (what each does is in the table)
                </legend>
                @for (k of switchKeys; track k) {
                  <label>
                    <input
                      type="checkbox"
                      [checked]="draft().switches[k]"
                      (change)="toggle(k, $any($event.target).checked)"
                      [attr.data-testid]="'lab-sw-input-' + k"
                    />
                    <span>{{ switchLabels[k] }}</span>
                  </label>
                }
                <label>
                  <input
                    type="checkbox"
                    [checked]="draft().paused"
                    (change)="togglePause($any($event.target).checked)"
                    data-testid="lab-sw-input-paused"
                  />
                  <span>Pause the laboratory for this organisation</span>
                </label>
              </fieldset>
            </rk-confirm-action>
          } @else if (ctx.settings()) {
            <span class="small muted" data-testid="lab-switches-readonly"
              >Read only — changing them needs <code>lab.admin</code>.</span
            >
          }
        </div>
        @if (saveNotice(); as n) {
          <p
            class="notice"
            [class]="'notice notice--' + n.tone"
            role="status"
            data-testid="lab-switches-notice"
          >
            <span>{{ n.text }}</span>
          </p>
        }
        @let st = ctx.settingsState();
        @if (st.status === 'unavailable') {
          <rk-state status="unavailable" [message]="st.message" testId="lab-switches-unavailable" />
        } @else if (ctx.settings(); as set) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Laboratory switches table"
          >
            <table class="rk-table">
              <caption class="sr-only">
                Laboratory switches
              </caption>
              <thead>
                <tr>
                  <th scope="col">Switch</th>
                  <th scope="col">Platform</th>
                  <th scope="col">This organisation</th>
                  <th scope="col">Effective</th>
                </tr>
              </thead>
              <tbody>
                @for (k of switchKeys; track k) {
                  <tr [attr.data-testid]="'lab-sw-' + k">
                    <th scope="row" class="wrap">
                      {{ switchLabels[k] }}
                      <div class="cell-sub">{{ switchHints[k] }}</div>
                    </th>
                    <td><rk-chip [state]="sw(set.platform[k])" size="sm" /></td>
                    <td><rk-chip [state]="sw(set.organisation[k])" size="sm" /></td>
                    <td [attr.data-testid]="'lab-sw-effective-' + k">
                      <rk-chip [state]="sw(set.effective[k])" size="sm" />
                      <div class="cell-sub">{{ source(k) }}</div>
                    </td>
                  </tr>
                }
                <tr data-testid="lab-sw-paused">
                  <th scope="row">Organisation pause</th>
                  <td><span class="muted">—</span></td>
                  <td>
                    <rk-chip [state]="pauseState(set.paused)" size="sm" />
                  </td>
                  <td><span class="muted">—</span></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="side body-pad">
            Worker
            {{ set.workerEnabled === null ? 'not sent' : set.workerEnabled ? 'on' : 'off' }} · at
            most {{ set.maxActiveInvestigations ?? 'not sent' }} active investigation(s) · at most
            {{ set.maxInterventions ?? 'not sent' }} interventions and
            {{ set.maxCoalitions ?? 'not sent' }} coalition replays per attribution
            @if (set.updatedAtUtc) {
              · changed {{ stamp(set.updatedAtUtc) }}
            }
          </p>
        } @else {
          <rk-state [panel]="settingsPanel()" (retry)="ctx.load()" />
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class LabHomePageComponent implements OnInit {
  private readonly api = inject(LabApiService);
  readonly ctx = inject(LabContextService);
  private readonly activity = inject(LabActivityService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly kinds = LAB_INVESTIGATION_KINDS;
  readonly kindLabels = KIND_LABELS;
  readonly outcomes = LAB_OUTCOMES;
  readonly outcomeLabels = OUTCOME_LABELS;
  readonly statuses = LAB_INVESTIGATION_STATUSES;
  readonly switchKeys = LAB_SWITCHES;
  readonly switchLabels = SWITCH_LABELS;
  readonly switchHints = SWITCH_HINTS;
  readonly changeWord = CHANGE_WORD;
  readonly reasonSpec = { min: LAB_REASON.min, max: LAB_REASON.max };

  readonly filter = signal<LabListFilter>({ kind: '', outcome: '', status: '', page: 1 });
  readonly state = signal<LabState<PagedData<LabInvestigationSummary>>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly settingsPanel = computed(() => asPanel(this.ctx.settingsState()));
  readonly readAt = signal<string | null>(null);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly pager = computed(() => this.state().data?.pager ?? null);
  readonly pages = computed(() => {
    const p = this.pager();
    return p && p.itemCountPerPage > 0
      ? Math.max(1, Math.ceil(p.totalItemCount / p.itemCountPerPage))
      : 1;
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.rows();
    if (!r.length) return [];
    const n = (f: (x: LabInvestigationSummary) => boolean) => r.filter(f).length;
    const of = `of ${r.length} shown`;
    const trials = r.reduce((a, x) => a + (x.trialCount ?? 0), 0);
    const unknownTrials = n((x) => x.trialCount === null);
    return [
      {
        label: 'Running or queued',
        value: n((x) => x.status === 'Running' || x.status === 'Queued'),
        caption: of,
        testId: 'lab-kpi-live',
      },
      {
        label: 'Worth a strategy experiment',
        value: n((x) => x.outcome === 'WorthStrategyExperiment'),
        caption: `${of} · recommends a bounded campaign, not a claim`,
      },
      {
        label: 'Unresolved',
        value: n((x) => x.outcome === 'Unresolved'),
        caption: of,
        tone: n((x) => x.outcome === 'Unresolved') ? 'warn' : undefined,
      },
      {
        label: 'Trials recorded',
        value: trials,
        unit: 'trials',
        caption: unknownTrials
          ? `over the ${r.length - unknownTrials} shown that report one`
          : `over the ${r.length} shown`,
        testId: 'lab-kpi-trials',
      },
    ];
  });

  // ── switches ──
  readonly draft = signal<SettingsDraft>({
    switches: Object.fromEntries(LAB_SWITCHES.map((k) => [k, false])) as Record<LabSwitch, boolean>,
    paused: false,
  });
  readonly diff = computed(() => {
    const s = this.ctx.settings();
    return s ? settingsDiff(s, this.draft()) : [];
  });
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly saveNotice = signal<{ tone: 'ok' | 'info' | 'warn'; text: string } | null>(null);
  readonly resetDraft = (): string | null => {
    const s = this.ctx.settings();
    if (!s) return 'The switches have not been read.';
    this.draft.set(draftOf(s));
    this.saveError.set(null);
    return null;
  };

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    let f = filterOf(q);
    if (!q.keys.length) {
      const saved = readSaved();
      if (saved) f = { ...saved, page: 1 };
    }
    this.filter.set(f);
    this.load();
    // A lab push or a reconnect re-reads the list; while the hub is down it polls only when a row is still live.
    const sub = this.activity.changes('investigations').subscribe((t) => {
      if (t.cause === 'poll' && !anyLive(this.rows())) return;
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  setFilter(patch: Partial<LabListFilter>, resetPage = true): void {
    const f = { ...this.filter(), ...patch, ...(resetPage ? { page: 1 } : {}) };
    this.filter.set(f);
    appStorage.setItem(
      LAB_FILTER_KEY,
      JSON.stringify({ kind: f.kind, outcome: f.outcome, status: f.status }),
    );
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: filterQuery(f),
      replaceUrl: true,
    });
    this.load();
  }

  load(): void {
    const f = this.filter();
    this.state.update((s) => (s.data ? s : LOADING));
    this.api
      .investigations({
        kind: f.kind,
        outcome: f.outcome,
        status: f.status,
        currentPage: f.page,
        itemCountPerPage: 25,
      })
      .subscribe({
        next: (r) => {
          this.state.set(
            labEnvelope(
              r,
              'investigation list',
              'The engine refused the list.',
              (d) => !d.data?.length,
            ),
          );
          this.readAt.set(new Date().toISOString());
        },
        error: (e) =>
          this.state.set(
            labFailure(e, 'investigation list', 'The investigations could not be read.'),
          ),
      });
  }

  toggle(k: LabSwitch, on: boolean): void {
    this.draft.update((d) => ({ ...d, switches: { ...d.switches, [k]: on } }));
  }
  togglePause(on: boolean): void {
    this.draft.update((d) => ({ ...d, paused: on }));
  }

  save(c: RkConfirmation): void {
    const s = this.ctx.settings();
    if (!s) return;
    const body = settingsChange(s, this.draft(), c.reason ?? '');
    if (!body) return;
    this.saveError.set(null);
    this.saveNotice.set(null);
    this.saving.set(true);
    this.api.saveSettings(body).subscribe({
      next: (r) => {
        const o = writeOutcome(r);
        if (o.kind === 'done') {
          if (r.data) this.ctx.adopt(r.data);
          else this.ctx.load();
          this.saveNotice.set({ tone: 'ok', text: 'Switches changed.' });
        } else if (o.kind === 'pending') this.saveNotice.set({ tone: 'info', text: o.text });
        else if (o.kind === 'conflict') {
          this.saveNotice.set({ tone: 'warn', text: o.text });
          this.ctx.load();
        } else this.saveError.set(o.text);
        this.saving.set(false);
      },
      error: (e) => {
        const f = labFailure(e, 'laboratory', 'The switches could not be changed.');
        this.saveError.set(f.message ?? 'The switches could not be changed.');
        this.saving.set(false);
      },
    });
  }

  kind(k: string): string {
    return kindLabel(k);
  }
  trigger(t: string): string {
    return TRIGGER_LABELS[t] ?? t;
  }
  outcome(r: LabInvestigationSummary) {
    return outcomeState(r.outcome, r.outcomeRaw);
  }
  status(s: string) {
    return statusState(s);
  }
  compute(s: number | null): string {
    return computeText(s);
  }
  tokens(n: number | null): string {
    return n === null ? 'tokens not recorded' : countText(n, 'LLM token');
  }
  budget(r: LabInvestigationSummary): string {
    return budgetText(r);
  }
  link(state: LabInvestigationSummary['closestPrior']['state']): string {
    return state === 'withheld'
      ? 'hidden from you'
      : state === 'none'
        ? 'none — a fresh question'
        : linkText(state, '');
  }
  sw(v: boolean | null): RkState {
    return v === null ? { tone: 'neutral', label: 'not sent' } : switchState(v, 'On', 'Off');
  }
  pauseState(paused: boolean): RkState {
    return paused ? { tone: 'bad', label: 'Paused' } : { tone: 'neutral', label: 'Not paused' };
  }
  source(k: LabSwitch): string {
    const s = this.ctx.settings();
    return s ? switchSource(s, k) : '';
  }
  stamp(iso: string | null): string {
    return iso ? utcStamp(iso) : 'not sent';
  }
}

function readSaved(): Omit<LabListFilter, 'page'> | null {
  try {
    const raw = appStorage.getItem(LAB_FILTER_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<LabListFilter>;
    return {
      kind: typeof v.kind === 'string' ? v.kind : '',
      outcome: typeof v.outcome === 'string' ? v.outcome : '',
      status: typeof v.status === 'string' ? v.status : '',
    };
  } catch {
    return null;
  }
}
