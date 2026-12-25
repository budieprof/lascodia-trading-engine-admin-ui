import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import { LOADING } from '@features/research-studio/model/panel-state';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkMiniChartComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  shortSha,
  utcStamp,
  type RkChartTable,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import type { EChartsOption } from 'echarts';

import { recoveryOption, recoveryTable } from '../../model/lab-charts';
import {
  asPanel,
  concerns,
  labEnvelope,
  labFailure,
  minimumRecovered,
  nullPointState,
  pct,
  type LabState,
} from '../../model/lab.logic';
import { LabApiService } from '../../services/lab-api.service';
import { LabActivityService } from '../../services/lab-context.service';
import type { LabCalibrationRun, LabCurveNull, LabProtocolCurve } from '../../types/lab.types';

/** At least this many null cases per point (exit AL-1.calibration-null). */
const MIN_NULLS = 20;

/**
 * Calibration (plan §5.12, §5.6): for each evaluation protocol, how often the evaluator recovers a known effect per grid
 * cell (signal strength on the axis, one line per episodes count, one chart per correlated-variant count k, Wilson 95%
 * whiskers), and the null false-admission rate per point as chips against the 5% bar, with the raw evidence. The curve is
 * evaluator-level (the rule is given; the search is not run) — end-to-end recovery stays SD-5's measure. Answer keys
 * never reach the console.
 */
@Component({
  selector: 'app-lab-calibration',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkMiniChartComponent,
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
    @let s = state();
    @if (run(); as r) {
      <rk-page-shell
        [eyebrow]="
          'Calibration run #' + r.calibrationRunId + ' · ' + (r.schema ?? 'lab-calibration/1')
        "
        [title]="
          r.setName ? 'Calibration on ' + r.setName : 'Calibration run #' + r.calibrationRunId
        "
        [trail]="trail()"
        [facts]="facts()"
        [kpis]="kpis()"
        kpiLabel="This calibration"
        [asOf]="readAt()"
        [source]="'alpha-lab/calibrations/' + r.calibrationRunId"
        testId="lab-calibration"
      >
        <ng-container rkStatus>
          <rk-chip [state]="statusChip()" testId="lab-cal-status" />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="s.status === 'loading'" (refresh)="load()" />
        </ng-container>
        <p rkLede class="lede">
          How often each protocol recovers a known effect, and how often it admits a null — against
          {{ barPhrase() }}.
        </p>

        @for (p of r.protocols; track p.protocol) {
          <rk-section
            [title]="'Protocol ' + p.protocol"
            [testId]="'lab-cal-protocol-' + p.protocol"
            [tone]="protocolTone(p)"
          >
            <div class="body-pad">
              <rk-fact-grid [facts]="protocolFacts(p)" [columns]="4" />
              <h4 class="small">Smallest effect recovered at least 80 % of the time</h4>
              <div
                class="rk-table-wrap mde"
                tabindex="0"
                role="region"
                [attr.aria-label]="'Smallest recovered effect, ' + p.protocol"
              >
                <table class="rk-table" [attr.data-testid]="'lab-cal-mde-' + p.protocol">
                  <thead>
                    <tr>
                      <th scope="col">Episodes</th>
                      @for (k of r.variants; track k) {
                        <th scope="col" class="num">k = {{ k }}</th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (e of r.episodes; track e) {
                      <tr>
                        <th scope="row">{{ e }}</th>
                        @for (k of r.variants; track k) {
                          <td class="num">{{ mde()[p.protocol + '|' + e + '|' + k] }}</td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <h4 class="small">Recovery per cell</h4>
              @if (p.cells.length) {
                <div class="charts">
                  @for (k of r.variants; track k) {
                    <rk-mini-chart
                      [title]="'k = ' + k + ' correlated variant' + (k === 1 ? '' : 's')"
                      unit="% recovered"
                      note="Strength in pips per active bar · whiskers: Wilson 95 % interval, in their line's colour"
                      [options]="charts()[p.protocol + '|' + k] ?? {}"
                      [table]="tables()[p.protocol + '|' + k] ?? null"
                      [emptyMessage]="hasK(p, k) ? null : 'No cell at this k.'"
                      [testId]="'lab-cal-chart-' + p.protocol + '-k' + k"
                      [tableTestId]="'lab-cal-table-' + p.protocol + '-k' + k"
                    />
                  }
                </div>
              } @else {
                <p class="muted">No recoverable cell was produced for this protocol.</p>
              }
              <h4 class="small">Null false admissions per point ({{ barPhrase() }})</h4>
              <p class="side m0">
                Each chip gives the admissions seen and the Wilson 95 % upper bound. Green only when
                even the bound is under the bar; the engine's own check uses the observed rate.
              </p>
              @if (p.nulls.length) {
                <div class="chips-grid" [attr.data-testid]="'lab-cal-nulls-' + p.protocol">
                  @for (n of p.nulls; track n.point) {
                    <span class="small">
                      {{ n.episodes ?? 'unknown' }} episodes · k {{ n.variants ?? 'unknown' }}
                      <rk-chip
                        [state]="nullChip(n)"
                        size="sm"
                        [testId]="'lab-cal-null-' + p.protocol + '-' + n.point"
                      />
                    </span>
                  }
                </div>
              } @else {
                <p class="muted">No null point was produced for this protocol.</p>
              }
            </div>
          </rk-section>
        } @empty {
          <rk-state
            status="empty"
            emptyText="No curve yet. The calibration runner writes it when the run completes."
            testId="lab-cal-empty"
          />
        }

        <rk-section title="Raw evidence" testId="lab-cal-evidence">
          <div class="body-pad">
            @if (r.evidenceLinks.length) {
              <ul class="list">
                @for (l of r.evidenceLinks; track l) {
                  <li>
                    <code>{{ l }}</code>
                  </li>
                }
              </ul>
            } @else {
              <p class="muted m0">No evidence file named.</p>
            }
            @if (r.outcomesDigest) {
              <p class="side">
                Outcomes digest <code [title]="r.outcomesDigest">{{ sha(r.outcomesDigest) }}</code>
              </p>
            }
            @if (r.caseRefusals.length) {
              <details data-testid="lab-cal-refusals">
                <summary>{{ r.caseRefusals.length }} case(s) refused</summary>
                <ul class="list">
                  @for (x of r.caseRefusals; track $index) {
                    <li>{{ x }}</li>
                  }
                </ul>
              </details>
            }
          </div>
        </rk-section>
      </rk-page-shell>
    } @else if (s.status === 'unavailable') {
      <p class="muted small m0" data-testid="lab-unavailable">
        Shown here once the engine serves the laboratory.
      </p>
    } @else if (s.status === 'loading') {
      <rk-skeleton shape="chart" label="Loading the calibration…" />
    } @else {
      <rk-state [panel]="panel()" (retry)="load()" />
    }
  `,
})
export class LabCalibrationPageComponent implements OnInit {
  private readonly api = inject(LabApiService);
  private readonly activity = inject(LabActivityService);
  private readonly route = inject(ActivatedRoute);
  private readonly theme = inject(ThemeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly id = signal(0);
  readonly state = signal<LabState<LabCalibrationRun>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly run = computed(() => this.state().data);
  readonly readAt = signal<string | null>(null);
  private readonly dark = computed(() => this.theme.theme() === 'dark');
  /** The bar the engine sent; null = not sent (never a guessed 5 %). */
  readonly barValue = computed(() => this.run()?.nullAdmissionBar ?? null);
  readonly bar = computed(() => {
    const b = this.barValue();
    return b === null ? 'bar not sent' : pct(b);
  });
  readonly barPhrase = computed(() => {
    const b = this.barValue();
    return b === null ? 'a bar the engine did not send' : `the ${pct(b)} bar`;
  });

  readonly statusChip = computed<RkState>(() => {
    const s = this.run()?.status;
    if (s === 'Completed') return { tone: 'ok', label: 'Completed' };
    if (s === 'Running' || s === 'Queued') return { tone: 'info', label: s };
    if (s === 'Failed' || s === 'Refused') return { tone: 'bad', label: s };
    return { tone: 'neutral', label: s ?? 'status not sent' };
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const r = this.run();
    if (!r) return [];
    const t: RkCrumb[] = [];
    if (r.investigationId)
      t.push({
        kind: 'Investigation',
        label: `#${r.investigationId}`,
        route: ['/research-studio/lab/investigations', r.investigationId],
      });
    if (r.syntheticSetId)
      t.push({
        kind: 'Synthetic set',
        label: `#${r.syntheticSetId}`,
        route: '/research-studio/lab/synthetic-sets',
        queryParams: { set: r.syntheticSetId },
      });
    t.push({ kind: 'Calibration', label: `#${r.calibrationRunId}` });
    return t;
  });

  readonly facts = computed<RkFact[]>(() => {
    const r = this.run();
    if (!r) return [];
    return [
      {
        label: 'Protocols',
        value: r.protocols.map((p) => p.protocol).join(', ') || r.protocolVersion,
        mono: true,
        empty: 'not sent',
      },
      { label: 'Source', value: r.source, empty: 'not sent' },
      {
        label: 'Grid',
        value: `${r.strengths.length} strengths × ${r.episodes.length} episode counts × ${r.variants.length} k`,
        aside: r.strengths.length ? `strengths ${r.strengths.join(', ')} pips` : undefined,
      },
      {
        label: 'Completed (UTC)',
        value: r.completedAtUtc ? utcStamp(r.completedAtUtc) : null,
        empty: 'not yet',
      },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.run();
    if (!r) return [];
    const cells = r.strengths.length * r.episodes.length * r.variants.length;
    const nullPoints = r.episodes.length * r.variants.length;
    return [
      {
        label: 'Evaluations',
        value: r.evaluations,
        caption: 'each a recorded trial',
        testId: 'lab-cal-kpi-evaluations',
      },
      {
        label: 'Trials recorded',
        value: r.trialsRecorded,
        unit: 'trials',
        testId: 'lab-cal-kpi-trials',
      },
      ...r.protocols.map<RkKpi>((p) => ({
        label: `${p.protocol} cells`,
        value: p.cellsProduced ?? p.cells.length,
        caption: cells ? `of ${cells} grid cells` : 'grid not sent',
        tone: cells && (p.cellsProduced ?? p.cells.length) < cells ? 'warn' : undefined,
      })),
      ...r.protocols.map<RkKpi>((p) => {
        const within = p.nullPointsWithinBar ?? p.nulls.filter((n) => n.withinBar === true).length;
        return {
          label: `${p.protocol} nulls under the bar (observed rate)`,
          value: within,
          caption: nullPoints ? `of ${nullPoints} null points` : 'grid not sent',
          tone: nullPoints && within < nullPoints ? 'bad' : 'ok',
          testId: `lab-cal-kpi-nulls-${p.protocol}`,
        };
      }),
    ];
  });

  ngOnInit(): void {
    this.id.set(Number(this.route.snapshot.paramMap.get('id')));
    this.load();
    // A push about this run (progress or completion) or a reconnect re-reads it; while the hub is down, a running run polls.
    const sub = this.activity.changes('calibration').subscribe((t) => {
      if (!concerns(t, 'lab-calibration', this.id())) return;
      const st = this.run()?.status;
      if (t.cause === 'poll' && st !== 'Running' && st !== 'Queued') return;
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  load(): void {
    this.state.update((s) => (s.data ? s : LOADING));
    this.api.calibration(this.id()).subscribe({
      next: (r) => {
        this.state.set(
          labEnvelope(r, 'calibration run', 'The engine refused to read the calibration.'),
        );
        this.readAt.set(new Date().toISOString());
      },
      error: (e) =>
        this.state.set(labFailure(e, 'calibration run', 'The calibration could not be read.')),
    });
  }

  protocolFacts(p: LabProtocolCurve): RkFact[] {
    return [
      { label: 'Cells produced', value: p.cellsProduced ?? p.cells.length },
      {
        label: 'Worst null admission',
        value: pct(p.worstNullAdmission, 1),
        aside: this.barValue() === null ? 'bar not sent' : `bar ${this.bar()}`,
      },
      {
        label: 'Fewest nulls at a point',
        value: p.minNullsPerPoint,
        aside: `at least ${MIN_NULLS} needed`,
        asideTone:
          p.minNullsPerPoint !== null && p.minNullsPerPoint < MIN_NULLS ? 'warn' : undefined,
        empty: 'not recorded',
      },
      {
        label: 'Null points under the bar (observed rate)',
        value: p.nullPointsWithinBar,
        aside: `of ${p.nulls.length}`,
        empty: 'not recorded',
      },
    ];
  }

  protocolTone(p: LabProtocolCurve): 'bad' | null {
    const bar = this.barValue();
    return p.nulls.some(
      (n) =>
        n.withinBar === false ||
        (bar !== null && n.admitted.rate !== null && n.admitted.rate > bar),
    )
      ? 'bad'
      : null;
  }

  /** One option and table per protocol × k, built once per read (charts never re-render on change detection). */
  readonly charts = computed<Record<string, EChartsOption>>(() => {
    const r = this.run();
    const out: Record<string, EChartsOption> = {};
    if (!r) return out;
    for (const p of r.protocols)
      for (const k of r.variants)
        out[`${p.protocol}|${k}`] = recoveryOption(p, k, r.strengths, r.episodes, this.dark());
    return out;
  });
  readonly tables = computed<Record<string, RkChartTable>>(() => {
    const r = this.run();
    const out: Record<string, RkChartTable> = {};
    if (!r) return out;
    for (const p of r.protocols)
      for (const k of r.variants) out[`${p.protocol}|${k}`] = recoveryTable(p, k);
    return out;
  });
  /** Per protocol × episodes × k: the smallest strength recovered ≥ 80 % of the time ("not reached" otherwise). */
  readonly mde = computed<Record<string, string>>(() => {
    const r = this.run();
    const out: Record<string, string> = {};
    if (!r) return out;
    for (const p of r.protocols)
      for (const m of minimumRecovered(p.cells, r.episodes, r.variants, 0.8))
        out[`${p.protocol}|${m.episodes}|${m.variants}`] =
          m.strength === null ? 'not reached' : `${m.strength} pips`;
    return out;
  });
  hasK(p: LabProtocolCurve, k: number): boolean {
    return p.cells.some((c) => c.variants === k);
  }
  nullChip(n: LabCurveNull): RkState {
    return nullPointState(n, this.barValue(), MIN_NULLS);
  }
  sha(h: string): string {
    return shortSha(h);
  }
}
