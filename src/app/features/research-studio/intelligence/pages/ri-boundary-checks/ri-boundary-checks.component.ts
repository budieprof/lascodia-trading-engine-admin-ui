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
  RkStateComponent,
  num,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';
import { LOADING, envelopeState, failureState, type PanelState } from '../../../model/panel-state';

import { RiPagerComponent, RiRefComponent, RiStaleComponent } from '../../components/ri-kit';
import { INTEL } from '../../model/ri-links';
import { boundaryVerdict } from '../../model/ri-method';
import { riState } from '../../model/ri-states';
import { readInt, readStr, writeQuery } from '../../model/ri-url';
import { newest } from '../../model/ri-view-stops';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import { BOUNDARY_KINDS, BOUNDARY_OUTCOMES, type BoundaryCheck } from '../../types/ri-method.types';
import { countOf, type BoundaryCheckTotals, type RiPage } from '../../types/ri-totals.types';

const PAGE = 50;

/** A KPI the engine did not count (an older engine without list totals) — never counted over the page. */
const NOT_COUNTED = 'not counted by the engine';

/**
 * RI-12 decision-boundary checks (FR-35, `GET boundary-checks/list`, intel.read): what was re-read immediately before each
 * irreversible step of `holdout.confirm` (the holdout window is spent) and `candidate.handoff` (a Paused draft strategy is
 * created) — Crossed exactly once, Stopped with the premise that failed (nothing irreversible ran), or Replayed (a lost
 * acknowledgement answered from the record). Filter by boundary, outcome and — usually from a deep link — question,
 * investigation (its question), registration, confirmation or agent run (feat/ri 16180fd31); filters and the page live
 * in the URL. Checks whose question, confirmation, handoff or strategy is hidden from the viewer are removed by the engine
 * before counting. Read only.
 */
@Component({
  selector: 'app-ri-boundary-checks',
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
    RkStateComponent,
    RiPagerComponent,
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
        min-width: 0;
      }
      .filters .input {
        width: auto;
        max-width: 100%;
      }
      .more {
        flex-basis: 100%;
      }
      .more > summary {
        cursor: pointer;
        color: var(--accent);
        font-size: 12px;
      }
      .more .filters {
        margin-top: 6px;
      }
      .cell-sub {
        display: block;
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
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · Decision boundary"
      title="Decision boundary"
      [kpis]="kpis()"
      kpiLabel="Boundary checks at a glance"
      [asOf]="kpiAsOf()"
      [source]="source()"
      testId="ri-bc-page"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load(!!state().data)" />
      </ng-container>
      <p rkLede class="lede" role="note">
        Before an irreversible step the engine re-reads six premises in order — eligibility,
        evidence, objections, budget, permissions, risk — under a lock. The first failure stops the
        step; a revocation between proposal and application wins. It all happens on its own.
      </p>
      <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="load()" />

      <rk-section
        title="Checks"
        [count]="total()"
        countNoun="checks visible to you"
        hint="Newest first."
        [flush]="rows().length > 0"
      >
        <form rkToolbar class="filters" (ngSubmit)="apply()" aria-label="Filter boundary checks">
          <label>
            Boundary
            <select
              class="input"
              name="boundary"
              [(ngModel)]="boundary"
              data-testid="ri-bc-boundary"
            >
              <option value="">Both</option>
              @for (b of boundaries; track b) {
                <option [value]="b">{{ b }}</option>
              }
            </select>
          </label>
          <label>
            Outcome
            <select class="input" name="outcome" [(ngModel)]="outcome" data-testid="ri-bc-outcome">
              <option value="">Any</option>
              @for (o of outcomes; track o) {
                <option [value]="o">{{ o }}</option>
              }
            </select>
          </label>
          <button type="submit" class="btn btn-sm">Apply</button>
          <details class="more" [open]="moreOpen">
            <summary
              >More filters{{ idFilterCount() ? ' (' + idFilterCount() + ' set)' : '' }}</summary
            >
            <div class="filters">
              <label>
                Question id
                <input
                  class="input"
                  name="question"
                  size="7"
                  inputmode="numeric"
                  [(ngModel)]="question"
                  data-testid="ri-bc-question"
                />
              </label>
              <label>
                Investigation id
                <input
                  class="input"
                  name="inv"
                  size="7"
                  inputmode="numeric"
                  [(ngModel)]="investigation"
                  data-testid="ri-bc-investigation"
                />
              </label>
              <label>
                Registration id
                <input
                  class="input"
                  name="reg"
                  size="7"
                  inputmode="numeric"
                  [(ngModel)]="registration"
                  data-testid="ri-bc-registration"
                />
              </label>
              <label>
                Confirmation id
                <input
                  class="input"
                  name="conf"
                  size="7"
                  inputmode="numeric"
                  [(ngModel)]="confirmation"
                  data-testid="ri-bc-confirmation"
                />
              </label>
              <label>
                Agent run id
                <input
                  class="input"
                  name="run"
                  size="7"
                  inputmode="numeric"
                  [(ngModel)]="run"
                  data-testid="ri-bc-run"
                />
              </label>
            </div>
          </details>
          @if (problem()) {
            <span class="small bad" role="alert">{{ problem() }}</span>
          }
        </form>

        @if (state().status === 'loading') {
          <rk-skeleton shape="table" [count]="6" label="Loading the boundary checks…" />
        } @else if (!rows().length) {
          <rk-state
            [panel]="state()"
            (retry)="load()"
            emptyText="No boundary check recorded. One is written before every confirmation and handoff."
          />
        } @else {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Boundary checks table">
            <table class="rk-table" data-testid="ri-bc-table">
              <caption class="sr-only"> Boundary checks, newest first </caption>
              <thead>
                <tr>
                  <th scope="col">Check</th>
                  <th scope="col" class="w-text">Outcome</th>
                  <th scope="col">Stopped at</th>
                  <th scope="col">Subject</th>
                  <th scope="col">Agent run</th>
                  <th scope="col">Related</th>
                  <th scope="col">Changed premises</th>
                  <th scope="col">Checked (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (b of rows(); track b.id) {
                  <tr [attr.data-testid]="'ri-bc-row-' + b.id">
                    <th scope="row">
                      <a [routerLink]="[intel, 'boundary-checks', b.id]"
                        >#{{ b.id }} {{ b.boundary }}</a
                      >
                    </th>
                    <td>
                      <rk-chip [state]="chip('boundaryOutcome', b.outcome)" size="sm" />
                      <span class="cell-sub">{{ verdict(b) }}</span>
                    </td>
                    <td>
                      @if (b.stopCheck) {
                        <rk-chip tone="bad" [label]="b.stopCheck" size="sm" />
                      } @else {
                        <span class="muted">—</span>
                      }
                    </td>
                    <td><app-ri-ref [ref]="b.subjectRef" /></td>
                    <td>
                      <app-ri-ref kind="run" [id]="b.agentRunId" />
                      <span class="cell-sub">{{ b.agentRole }} · step {{ b.agentStepId }}</span>
                    </td>
                    <td>
                      <div class="chips">
                        @if (b.questionId) {
                          <app-ri-ref kind="question" [id]="b.questionId" />
                        }
                        <app-ri-ref kind="mandate" [id]="b.mandateId" />
                        @if (b.strategyId) {
                          <app-ri-ref kind="strategy" [id]="b.strategyId" />
                        }
                      </div>
                    </td>
                    <td>
                      @if (b.changedPremises.length) {
                        <div class="chips">
                          @for (c of b.changedPremises; track c) {
                            <rk-chip tone="warn" [label]="c" size="sm" />
                          }
                        </div>
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td class="num">{{ stamp(b.checkedAtUtc) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        <div rkFooter>
          @if (rows().length) {
            <app-ri-pager
              [page]="page()"
              [size]="pageSize"
              [shown]="rows().length"
              [total]="total()"
              [busy]="loading()"
              label="Boundary check pages"
              testId="ri-bc-pager"
              (go)="goPage($event)"
            />
          }
        </div>
      </rk-section>
    </rk-page-shell>
  `,
})
export class RiBoundaryChecksPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly boundaries = BOUNDARY_KINDS;
  readonly outcomes = BOUNDARY_OUTCOMES;
  readonly verdict = boundaryVerdict;
  readonly chip = riState;
  readonly pageSize = PAGE;
  boundary = '';
  outcome = '';
  question = '';
  investigation = '';
  registration = '';
  confirmation = '';
  run = '';
  moreOpen = false;
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly refreshError = signal<string | null>(null);
  readonly state = signal<PanelState<RiPage<BoundaryCheck, BoundaryCheckTotals>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? null);
  /** How many id filters are set (re-read on every load). */
  readonly idFilterCount = signal(0);

  /** Engine gaps/ri: counts over EVERY check matching the filters (the engine's `totals`), never the page. */
  readonly kpis = computed<RkKpi[]>(() => {
    if (!this.state().data) return [];
    const t = this.state().data!.totals ?? null;
    const scope = 'visible to you, all pages';
    const n = (o: string) => (t ? countOf(t.byOutcome, o) : null);
    const top = t ? Object.entries(t.byStopCheck).sort((a, b) => b[1] - a[1])[0] : undefined;
    const stopped = n('Stopped');
    return [
      { label: 'Checks', value: this.total(), caption: scope },
      {
        label: 'Crossed',
        value: n('Crossed'),
        caption: t ? scope : NOT_COUNTED,
        testId: 'ri-bc-kpi-crossed',
      },
      {
        label: 'Stopped',
        value: stopped,
        caption: t ? scope : NOT_COUNTED,
        tone: stopped ? 'bad' : undefined,
        testId: 'ri-bc-kpi-stopped',
      },
      {
        label: 'Replayed',
        value: n('Replayed'),
        caption: t ? scope : NOT_COUNTED,
        testId: 'ri-bc-kpi-replayed',
      },
      {
        label: 'Most common stop',
        value: top ? top[0] : null,
        caption: t
          ? top
            ? `${top[1]} of the ${num(stopped ?? 0)} stopped checks`
            : 'no stopped check'
          : NOT_COUNTED,
        testId: 'ri-bc-kpi-top-stop',
      },
    ];
  });

  /** The engine's count time — the strip's as-of (the read time only when the engine sent no totals). */
  readonly kpiAsOf = computed(() => this.state().data?.totals?.computedAtUtc ?? this.readAt());

  readonly source = computed(() => {
    const last = newest(this.rows().map((r) => r.checkedAtUtc));
    return last ? `engine boundary checks · newest ${utcStamp(last)}` : 'engine boundary checks';
  });

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParams ?? {};
    const pick = (k: string) => {
      const v = readInt(q, k);
      return v ? String(v) : '';
    };
    this.registration = pick('registrationId');
    this.confirmation = pick('confirmationId');
    this.run = pick('agentRunId');
    this.question = pick('questionId');
    this.investigation = pick('investigationId');
    this.boundary = readStr(q, 'boundary');
    this.outcome = readStr(q, 'outcome');
    this.page.set(readInt(q, 'page', 1) ?? 1);
    this.moreOpen = [
      this.registration,
      this.confirmation,
      this.run,
      this.question,
      this.investigation,
    ].some((v) => !!v);
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('boundary')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  goPage(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(quiet = false): void {
    const ids: (number | null)[] = [];
    for (const [v, label] of [
      [this.registration, 'registration'],
      [this.confirmation, 'confirmation'],
      [this.run, 'agent run'],
      [this.question, 'question'],
      [this.investigation, 'investigation'],
    ] as const) {
      const t = v.trim();
      if (t && !/^[1-9]\d*$/.test(t)) {
        this.problem.set(`The ${label} id is a positive whole number.`);
        return;
      }
      ids.push(t ? Number(t) : null);
    }
    this.problem.set(null);
    this.idFilterCount.set(ids.filter((x) => x !== null).length);
    if (this.router && this.route) {
      writeQuery(this.router, this.route, {
        boundary: this.boundary || null,
        outcome: this.outcome || null,
        registrationId: ids[0],
        confirmationId: ids[1],
        agentRunId: ids[2],
        questionId: ids[3],
        investigationId: ids[4],
        page: this.page() > 1 ? this.page() : null,
      });
    }
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.loading.set(true);
    this.api
      .boundaryChecks({
        boundary: this.boundary || null,
        outcome: this.outcome || null,
        registrationId: ids[0],
        confirmationId: ids[1],
        agentRunId: ids[2],
        questionId: ids[3],
        investigationId: ids[4],
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const s = envelopeState(
            r,
            'The engine refused the boundary checks.',
            (d) => !d?.data?.length,
          );
          if (quiet && this.state().data && s.status !== 'ready' && s.status !== 'empty') {
            this.refreshError.set(s.message ?? 'The engine refused the boundary checks.');
            return;
          }
          this.refreshError.set(null);
          this.state.set(s);
          this.readAt.set(new Date().toISOString());
        },
        error: (e) => {
          this.loading.set(false);
          const s = failureState<RiPage<BoundaryCheck, BoundaryCheckTotals>>(
            e,
            'Could not load the boundary checks.',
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
