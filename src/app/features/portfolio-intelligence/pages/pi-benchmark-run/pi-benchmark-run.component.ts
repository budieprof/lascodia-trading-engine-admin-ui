import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  num,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiBenchmarkResultsComponent } from '../../components/pi-benchmark-results/pi-benchmark-results.component';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  PASS_RATE_LABEL,
  PASS_RATE_TARGET,
  benchmarkState,
  familyLabel,
  familyScores,
  metricsOf,
  passRateState,
  passRateText,
  ratioText,
} from '../../model/pi-investigate';
import { positiveId } from '../../model/pi-logic';
import { riRoute } from '../../model/pi-routes';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import type { PortfolioBenchmarkRunDto } from '../../types/pi-investigate.types';

/** A count from the metrics payload, or "not recorded" (a missing count is never 0). */
function counted(v: number | undefined): string {
  return typeof v === 'number' && Number.isFinite(v) ? num(v) : 'not recorded';
}

/**
 * One benchmark run: the pass rate against the PLAN-DEFAULT bar (null = "not scored", never "below"), every score with
 * its denominator, per-family scores as a bar list whose rows filter the cases, the blocked RI-10 cases, and the cases
 * (`app-pi-benchmark-results`, failed first, detail in a side panel). Refresh re-reads the run AND its cases.
 */
@Component({
  selector: 'app-pi-benchmark-run',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PiBenchmarkResultsComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .bars {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .bar {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 2px 10px;
        width: 100%;
        padding: 4px 6px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        text-align: left;
        font: inherit;
        font-size: 12.5px;
        color: inherit;
        cursor: pointer;
      }
      .bar:hover {
        background: var(--rk-surface-hover);
      }
      .bar__n {
        font-variant-numeric: tabular-nums;
        color: var(--text-secondary);
        white-space: nowrap;
      }
      .bar .pi-bar {
        grid-column: 1 / -1;
      }
      .note {
        margin: 8px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    @if (id === null) {
      <div data-testid="pi-bmr-invalid">
        <app-pi-state [state]="invalidState">
          “{{ raw }}” is not a benchmark run id.
          <a routerLink="/portfolio-intelligence/benchmark">Benchmark</a>
        </app-pi-state>
      </div>
    } @else if (r(); as r) {
      <rk-page-shell
        [eyebrow]="'Benchmark run #' + r.id + ' · suite v' + r.suiteVersion + ' · ' + r.mode"
        [title]="r.label || 'Benchmark run #' + r.id"
        [trail]="trail()"
        [lede]="
          'Pass rate against the bar ' + passRateLabel + '. Blocked RI-10 cases are never scored.'
        "
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Scores"
        [asOf]="readAt()"
        source="engine benchmark run"
        testId="pi-bmr-page"
      >
        <ng-container rkStatus>
          <span data-testid="pi-bmr-status"><rk-chip [state]="runState(r.status)" /></span>
          <span data-testid="pi-bmr-bar"><rk-chip [state]="rateState(m())" /></span>
        </ng-container>
        <ng-container rkActions>
          <a class="btn btn-sm" routerLink="/portfolio-intelligence/benchmark">Benchmark</a>
          <app-refresh-button [refreshing]="loading()" (refresh)="refresh()" />
        </ng-container>
        <ng-container rkNotice>
          @if (r.statusReason) {
            <p class="notice small" role="status">{{ r.statusReason }}</p>
          }
        </ng-container>

        <div class="pi-stack">
          <div class="pi-pair">
            <rk-section
              title="By family"
              [count]="families().length"
              countNoun="families"
              hint="Passed of scored per family. Select a family to see its cases."
              testId="pi-bmr-metrics"
            >
              @if (m(); as m) {
                @if (families().length) {
                  <ul class="bars" data-testid="pi-bmr-families">
                    @for (f of families(); track f.family) {
                      <li>
                        <button
                          type="button"
                          class="bar"
                          (click)="showFamily(f.family)"
                          [attr.data-testid]="'pi-bmr-family-' + f.family"
                          [attr.aria-label]="
                            familyLabel(f.family) +
                            ' ' +
                            (f.passed === null ? f.raw : ratio(f.passed, f.scored)) +
                            ' — show its cases'
                          "
                        >
                          <span>{{ familyLabel(f.family) }}</span>&ngsp;<span class="bar__n">{{
                            f.passed === null ? f.raw : ratio(f.passed, f.scored)
                          }}</span>
                          @if (f.passed !== null && f.scored) {
                            <span
                              class="pi-bar"
                              [class.pi-bar--ok]="f.passed / f.scored >= target"
                              [class.pi-bar--bad]="f.passed / f.scored < target"
                              aria-hidden="true"
                              ><span [style.width.%]="(f.passed / f.scored) * 100"></span
                            ></span>
                          }
                        </button>
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="small muted">No family scored.</p>
                }
                @if (m.note) {
                  <p class="note">{{ m.note }}</p>
                }
              } @else {
                <p class="small muted">
                  {{
                    r.status === 'Running'
                      ? 'Scores appear when the run ends.'
                      : 'No scores recorded.'
                  }}
                </p>
              }
            </rk-section>

            <rk-section
              title="Blocked on RI-10"
              [count]="m()?.blockedCases?.length ?? null"
              countNoun="cases"
              hint="Cases that need RI-10 scoped stopping: not scored in this run."
              [tone]="(m()?.blockedCases?.length ?? 0) > 0 ? 'warn' : null"
            >
              @if (m()?.blockedCases?.length) {
                <ul class="small" data-testid="pi-bmr-blocked">
                  @for (b of m()!.blockedCases!; track b) {
                    <li
                      ><code>{{ b }}</code></li
                    >
                  }
                </ul>
              } @else {
                <p class="small muted">
                  {{ m() ? 'No case was blocked.' : 'Not recorded.' }}
                </p>
              }
            </rk-section>
          </div>

          <app-pi-benchmark-results [runId]="r.id" [families]="familyKeys()" />
        </div>
      </rk-page-shell>
    } @else {
      <app-pi-state
        [state]="state()"
        shape="kpis"
        unavailableTestId="pi-bmr-unavailable"
        (retry)="load()"
      >
        <a routerLink="/portfolio-intelligence/benchmark">Benchmark</a>
      </app-pi-state>
    }
  `,
})
export class PiBenchmarkRunPageComponent implements OnInit {
  private readonly api = inject(PiInvestigateApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly results = viewChild(PiBenchmarkResultsComponent);

  readonly passRateLabel = PASS_RATE_LABEL;
  readonly target = PASS_RATE_TARGET;
  readonly ratio = ratioText;
  readonly runState = benchmarkState;
  readonly rateState = passRateState;
  readonly familyLabel = familyLabel;
  readonly invalidState = { status: 'notFound', message: null } as const;
  raw = '';
  id: number | null = null;
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<PortfolioBenchmarkRunDto>>(LOADING);
  readonly r = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly m = computed(() => metricsOf(this.r()?.metrics));
  readonly families = computed(() => familyScores(this.m()));
  readonly familyKeys = computed(() => this.families().map((f) => f.family));

  readonly trail = computed<RkCrumb[]>(() => [
    { label: 'Benchmark', route: '/portfolio-intelligence/benchmark' },
    { kind: 'Run', label: `#${this.id}` },
  ]);

  readonly kpis = computed<RkKpi[]>(() => {
    const m = this.m();
    const r = this.r();
    if (!r) return [];
    return [
      {
        label: 'Pass rate',
        value: passRateText(m),
        caption: m
          ? `${ratioText(m.passed, m.scored)} passed · bar 90 % (plan default)`
          : 'no scores recorded',
        tone:
          passRateState(m).tone === 'bad'
            ? 'bad'
            : passRateState(m).tone === 'ok'
              ? 'ok'
              : undefined,
        testId: 'pi-bmr-passrate',
      },
      { label: 'Action correct', value: m ? ratioText(m.actionCorrect, m.scored) : 'not recorded' },
      {
        label: 'Provisional correct',
        value: m ? ratioText(m.provisionalCorrect, m.provisionalChecked) : 'not recorded',
      },
      {
        label: 'Out of vocabulary',
        value: counted(m?.outOfVocabulary),
        unit: 'answers',
        caption: 'the bar needs zero',
        tone: (m?.outOfVocabulary ?? 0) > 0 ? 'bad' : undefined,
      },
      {
        label: 'Blocked on RI-10',
        value: counted(m?.blockedOnRi10),
        unit: 'cases',
        caption: 'never scored',
      },
      {
        label: 'Tokens',
        value: num(r.tokensUsed),
        unit: 'tokens',
        caption: r.mandateId ? `charged to mandate #${r.mandateId}` : 'no mandate charged',
      },
    ];
  });

  readonly facts = computed<RkFact[]>(() => {
    const r = this.r();
    if (!r) return [];
    return [
      {
        label: 'Scored',
        value: ratioText(r.casesScored, r.caseCount),
        aside: 'cases',
        testId: 'pi-bmr-scored',
      },
      {
        label: 'Model',
        value: [r.provider, r.modelId].filter(Boolean).join(' · ') || null,
        empty: 'none (offline)',
      },
      { label: 'Prompt', value: r.promptVersion, mono: true },
      { label: 'Suite', value: `v${r.suiteVersion}`, aside: r.suiteDigest },
      {
        label: 'Mandate',
        value: r.mandateId ? `#${r.mandateId}` : null,
        route: riRoute.mandate(r.mandateId) ?? undefined,
        empty: 'none (offline)',
      },
      { label: 'Exit criteria', value: r.exitCriteriaMet ? 'met' : 'not met' },
      { label: 'Started', value: utcStamp(r.startedAtUtc) },
      {
        label: 'Completed',
        value: r.completedAtUtc ? utcStamp(r.completedAtUtc) : null,
        empty: 'not finished',
      },
    ];
  });

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    if (this.id === null) return;
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('benchmark').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  showFamily(family: string): void {
    this.results()?.showFamily(family);
  }

  /** The page's Refresh re-reads the run AND its cases (brief B7: it used to leave the cases stale). */
  refresh(): void {
    this.load(true);
    this.results()?.load();
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.run(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.state.set(piEnvelope(r, 'The engine refused the run.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the run.'));
      },
    });
  }
}
